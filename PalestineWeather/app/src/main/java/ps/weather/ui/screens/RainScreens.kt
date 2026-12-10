package ps.weather.ui.screens

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import ps.weather.data.RainAmounts
import ps.weather.data.RainAmountsRepository
import ps.weather.data.RainStation
import ps.weather.ui.Text
import ps.weather.ui.components.Load
import ps.weather.ui.components.LoadBox
import ps.weather.ui.components.PullRefresh
import ps.weather.ui.components.PwIcons
import ps.weather.ui.components.ScreenHeader
import ps.weather.ui.components.rememberLoad
import ps.weather.ui.map.MapProjection
import ps.weather.ui.map.PalestineShape
import ps.weather.ui.theme.Pw
import java.time.LocalDate
import kotlin.math.max
import kotlin.math.roundToInt
import androidx.compose.material3.Text as RawText

// «كميات الأمطار»: the reporters' approved totals for each rain spell, on a map of the stations,
// ranked, by governorate, and added up for the season. The same as the website's /rain page.

/** A spell's total's colour; the season's sums use the same steps three times as wide. */
private val STEPS = listOf(10.0 to Color(0xFFBFE3FF), 25.0 to Color(0xFF7CC4FF), 40.0 to Color(0xFF3D8FE0), 60.0 to Color(0xFF2459C8), Double.MAX_VALUE to Color(0xFF7B3FD6))
private fun rainColor(mm: Double, k: Int = 1) = STEPS.first { mm < it.first * k }.second
private fun mmText(v: Double) = "${v.roundToInt()} ملم"
private fun average(xs: List<RainStation>) = if (xs.isEmpty()) 0 else (xs.sumOf { it.mm } / xs.size).roundToInt()
private val Ink = Color(0xFF12241B)

/** The page as a picture to share: the spell shown (or the season's sums), its highest totals and the average. */
private fun rainShare(d: RainAmounts, season: Boolean, spell: Int): ps.weather.ui.PageShare? {
    if (d.events.isEmpty()) return null
    val list = (if (season) d.season else d.events.getOrElse(spell) { d.events.first() }.stations).sortedByDescending { it.mm }
    val top = list.firstOrNull() ?: return null
    val label = d.events.getOrElse(spell) { d.events.first() }.label
    val title = if (season) "مجموع الموسم" else if (label.startsWith("منخفض")) label else "منخفض $label"
    val tiles = list.drop(1).take(2).map { ps.weather.ui.ShareTile(it.name, "${it.mm.roundToInt()}") } +
        ps.weather.ui.ShareTile("المعدل", "${average(list)}")
    return ps.weather.ui.PageShare(
        kind = "كميات الأمطار", title = title, sub = "${list.size} محطة",
        big = "${top.mm.roundToInt()}", bigUnit = "ملم", headline = "أعلى كمية: ${top.name}",
        tiles = tiles, footer = "كل الكميات والخريطة", colors = ps.weather.ui.PageShare.RAIN, path = "rain",
        message = "كميات الأمطار · $title: الأعلى ${top.name} ${mmText(top.mm)}" +
            list.drop(1).take(4).joinToString("") { "، ${it.name} ${mmText(it.mm)}" } + " — طقس الوطن",
    )
}

@Composable
fun RainAmountsScreen(onBack: () -> Unit) {
    val (load, refresh) = rememberLoad("rain_amounts") { RainAmountsRepository.amounts() }
    var season by rememberSaveable { mutableStateOf(false) }
    var spell by rememberSaveable { mutableIntStateOf(0) }
    var byGov by rememberSaveable { mutableStateOf(false) }
    var openGov by rememberSaveable { mutableStateOf<String?>(null) }
    var all by rememberSaveable { mutableStateOf(false) }

    PullRefresh(load, refresh) {
        LazyColumn(contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item {
                ScreenHeader("كميات الأمطار", "قراءات مراسلي طقس الوطن", onBack) {
                    ps.weather.ui.PageShareButton { (load as? Load.Ok)?.value?.let { rainShare(it, season, spell) } }
                }
            }
            item {
                LoadBox(load, refresh) { d ->
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        RainBody(
                            d, season, spell, byGov, openGov, all,
                            onSeason = { season = it; all = false },
                            onSpell = { spell = it; all = false; openGov = null },
                            onByGov = { byGov = it; openGov = null },
                            onGov = { openGov = if (openGov == it) null else it },
                            onAll = { all = true },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun Segment(options: List<String>, selected: Int, modifier: Modifier = Modifier, small: Boolean = false, onSelect: (Int) -> Unit) {
    Row(
        modifier.clip(RoundedCornerShape(50)).background(Color.Black.copy(alpha = 0.18f)).padding(4.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        options.forEachIndexed { i, label ->
            val on = i == selected
            Box(
                Modifier.then(if (small) Modifier else Modifier.weight(1f)).clip(RoundedCornerShape(50))
                    .background(if (on) Color.White else Color.Transparent)
                    .clickable(role = Role.Tab) { onSelect(i) }
                    .padding(horizontal = if (small) 12.dp else 10.dp, vertical = if (small) 6.dp else 9.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(label, fontSize = if (small) 13.sp else 14.sp, fontWeight = if (on) FontWeight.Bold else FontWeight.Medium, color = if (on) Ink else Pw.Ink, maxLines = 1)
            }
        }
    }
}

@Composable
private fun RainBody(
    d: RainAmounts, season: Boolean, spell: Int, byGov: Boolean, openGov: String?, all: Boolean,
    onSeason: (Boolean) -> Unit, onSpell: (Int) -> Unit, onByGov: (Boolean) -> Unit, onGov: (String) -> Unit, onAll: () -> Unit,
) {
    if (d.events.isEmpty()) {
        Text("لا توجد قراءات معتمدة بعد لهذا الموسم", color = Pw.Muted, modifier = Modifier.fillMaxWidth().padding(24.dp), textAlign = TextAlign.Center)
        return
    }
    Segment(listOf("حسب المنخفض", "مجموع الموسم"), if (season) 1 else 0, Modifier.fillMaxWidth()) { onSeason(it == 1) }

    if (season) {
        val top = d.season.first()
        Stats(listOf("${top.mm.roundToInt()}" to "أعلى مجموع", "${d.events.size}" to "منخفضات منذ بداية الموسم", "${d.season.size}" to "محطة"), top.name)
        StationMap(d.season, 3)
        Legend(3)
        CardBox {
            Text("مجموع الموسم حتى الآن", fontSize = 17.sp, fontWeight = FontWeight.Bold)
            val shown = if (all) d.season else d.season.take(12)
            shown.forEachIndexed { i, s -> RankRow(i + 1, s, top.mm, 3, d.events.size) }
            if (d.season.size > shown.size) ShowAll(d.season.size, onAll)
            Text("المجموع من القراءات المعتمدة؛ المحطة التي لم تُرسل في كل المنخفضات يُذكر عدد ما أرسلت فيه.", fontSize = 12.sp, color = Pw.Muted)
        }
    } else {
        val ev = d.events.getOrElse(spell) { d.events.first() }
        val list = ev.stations
        val top = list.first()
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            d.events.forEachIndexed { i, e ->
                val on = e === ev
                Box(
                    Modifier.clip(RoundedCornerShape(50)).background(if (on) Color.White else Pw.Card)
                        .clickable(role = Role.Tab) { onSpell(i) }.padding(horizontal = 14.dp, vertical = 9.dp),
                ) { Text(e.label, fontSize = 14.sp, fontWeight = if (on) FontWeight.Bold else FontWeight.Normal, color = if (on) Ink else Pw.Ink) }
            }
        }
        CardBox {
            val dates = listOfNotNull(ev.from, ev.to?.takeIf { it != ev.from }).joinToString(" – ")
            Text("منخفض ${ev.label}${if (dates.isNotEmpty()) " · ⁦$dates⁩" else ""}", fontSize = 13.sp, color = Pw.Muted)
            Stats(listOf("${top.mm.roundToInt()}" to "أعلى كمية", "${average(list)}" to "المعدل (ملم)", "${list.size}" to "محطة"), top.name, inCard = true)
        }
        StationMap(list, 1)
        Legend(1)
        CardBox {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("ترتيب المحطات", fontSize = 17.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                Segment(listOf("الكل", "حسب المحافظة"), if (byGov) 1 else 0, small = true) { onByGov(it == 1) }
            }
            if (byGov) {
                list.groupBy { it.gov.ifBlank { "—" } }.entries.sortedByDescending { average(it.value) }.forEach { (g, xs) ->
                    val open = openGov == g
                    Row(
                        Modifier.fillMaxWidth().clickable(role = Role.Button) { onGov(g) }.padding(vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        RawText(g, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = Pw.Ink)
                        Text("· ${xs.size} محطة", fontSize = 12.sp, color = Pw.Muted, modifier = Modifier.weight(1f))
                        Text("المعدل ${average(xs)} ملم · أعلى ${xs.first().mm.roundToInt()}", fontSize = 13.sp)
                        Icon(if (open) PwIcons.Minus else PwIcons.Plus, null, tint = Pw.Muted, modifier = Modifier.size(16.dp))
                    }
                    if (open) xs.forEachIndexed { i, s -> RankRow(i + 1, s, top.mm, 1, 0) }
                    Box(Modifier.fillMaxWidth().height(1.dp).background(Pw.Line))
                }
            } else {
                val shown = if (all) list else list.take(10)
                shown.forEachIndexed { i, s -> RankRow(i + 1, s, top.mm, 1, 0) }
                if (list.size > shown.size) ShowAll(list.size, onAll)
            }
        }
    }
    Text(
        "المصدر: مراسلو طقس الوطن · الكميات بالملم لكل منخفض كما أرسلها المراسل وراجعها الفريق",
        fontSize = 12.sp, color = Pw.Muted, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth(),
    )
}

@Composable
private fun CardBox(content: @Composable () -> Unit) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(Pw.Card).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) { content() }
}

@Composable
private fun ShowAll(n: Int, onClick: () -> Unit) {
    Text("عرض كل المحطات ($n)", color = Pw.Link, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.clickable(role = Role.Button, onClick = onClick).padding(vertical = 6.dp))
}

/** Three tiles; the first one's caption carries the top station's name. */
@Composable
private fun Stats(tiles: List<Pair<String, String>>, topName: String, inCard: Boolean = false) {
    val row = @Composable {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            tiles.forEachIndexed { i, (v, label) ->
                Column(
                    Modifier.weight(1f).clip(RoundedCornerShape(16.dp)).background(Color.White.copy(alpha = 0.1f)).padding(vertical = 10.dp, horizontal = 6.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Text(v, fontSize = 24.sp, fontWeight = FontWeight.Bold)
                    if (i == 0) Row(horizontalArrangement = Arrangement.Center) {
                        Text("$label · ", fontSize = 12.sp, color = Pw.Muted, maxLines = 1)
                        RawText(topName, fontSize = 12.sp, color = Pw.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    } else Text(label, fontSize = 12.sp, color = Pw.Muted, textAlign = TextAlign.Center)
                }
            }
        }
    }
    if (inCard) row() else CardBox { row() }
}

@Composable
private fun RankRow(rank: Int, s: RainStation, maxMm: Double, k: Int, spells: Int) {
    Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("$rank", fontSize = 12.sp, color = Pw.Muted, modifier = Modifier.width(20.dp), textAlign = TextAlign.Center)
        Column(Modifier.width(104.dp)) {
            RawText(s.name, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = Pw.Ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Row {
                RawText(s.gov, fontSize = 11.sp, color = Pw.Muted, maxLines = 1)
                if (spells > 0 && s.n < spells) Text(" · ${s.n} من $spells", fontSize = 11.sp, color = Pw.Muted, maxLines = 1)
            }
        }
        Box(Modifier.weight(1f).height(10.dp)) {
            Box(
                Modifier.fillMaxWidth((s.mm / maxMm).toFloat().coerceIn(0.04f, 1f)).height(10.dp)
                    .clip(RoundedCornerShape(6.dp)).background(rainColor(s.mm, k)),
            )
        }
        Text(mmText(s.mm), fontSize = 14.sp, fontWeight = FontWeight.Bold, maxLines = 1)
    }
}

@Composable
private fun Legend(k: Int) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        STEPS.forEachIndexed { i, (top, c) ->
            val lo = if (i == 0) 0 else (STEPS[i - 1].first * k).roundToInt()
            val text = when {
                i == 0 -> "<${(top * k).roundToInt()}"
                top == Double.MAX_VALUE -> "$lo+"
                else -> "$lo–${(top * k).roundToInt()}"
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                Box(Modifier.size(width = 14.dp, height = 9.dp).clip(RoundedCornerShape(3.dp)).background(c))
                RawText("⁦$text⁩", fontSize = 10.sp, color = Pw.Muted)
            }
        }
        Text("ملم", fontSize = 10.sp, color = Pw.Muted)
    }
}

/** The stations as coloured dots on the outline; the five biggest carry their number. */
@Composable
private fun StationMap(list: List<RainStation>, k: Int) {
    val outer = remember { MapProjection.parse(PalestineShape.OUTER) }
    val regions = remember { PalestineShape.REGION_LINES.map(MapProjection::parse) }
    val lakes = remember { PalestineShape.LAKES.map(MapProjection::parse) }
    val pts = list.filter { it.lat != null && it.lon != null }
    // The West Bank by default, wider if a station lies outside it.
    var x0 = 50f; var y0 = 76f; var x1 = 126f; var y1 = 206f
    for (s in pts) {
        val p = MapProjection.point(s.lat!!, s.lon!!)
        x0 = minOf(x0, p.x - 4); x1 = max(x1, p.x + 4); y0 = minOf(y0, p.y - 4); y1 = max(y1, p.y + 4)
    }
    val w = x1 - x0; val h = y1 - y0
    val tm = rememberTextMeasurer()
    Box(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(Color.White.copy(alpha = 0.06f)).padding(6.dp),
        contentAlignment = Alignment.Center,
    ) {
        Canvas(Modifier.fillMaxWidth(0.9f).aspectRatio(w / h)) {
            val s = size.width / w
            fun t(p: Offset) = Offset((p.x - x0) * s, (p.y - y0) * s)
            drawPath(MapProjection.toPath(outer, true, ::t), Color.White.copy(alpha = 0.92f))
            drawPath(MapProjection.toPath(outer, true, ::t), Color(0xFF9FB3C4), style = Stroke(1.2f))
            lakes.forEach { drawPath(MapProjection.toPath(it, true, ::t), Color(0xFFCFE0EE)) }
            regions.forEach {
                drawPath(MapProjection.toPath(it, false, ::t), Color(0xFF8AA0B3), style = Stroke(1f, pathEffect = PathEffect.dashPathEffect(floatArrayOf(4f, 3f))))
            }
            val r = 1.7f * s
            pts.reversed().forEach { st ->
                val c = t(MapProjection.point(st.lat!!, st.lon!!))
                drawCircle(rainColor(st.mm, k), r, c)
                drawCircle(Color.White, r, c, style = Stroke(0.35f * s))
            }
            pts.take(5).forEach { st ->
                val c = t(MapProjection.point(st.lat!!, st.lon!!))
                val label = "${st.mm.roundToInt()}"
                val outline = tm.measure(label, TextStyle(fontSize = 10.sp, fontWeight = FontWeight.Bold, color = Color.White, drawStyle = Stroke(5f)))
                val text = tm.measure(label, TextStyle(fontSize = 10.sp, fontWeight = FontWeight.Bold, color = Ink))
                val at = Offset(c.x - text.size.width / 2f, c.y - r - text.size.height)
                drawText(outline, topLeft = at)
                drawText(text, topLeft = at)
            }
        }
    }
}

/** The home card: the latest spell's biggest totals, for ten days after it. */
@Composable
fun RainAmountsCard(onOpen: () -> Unit) {
    val (load, _) = rememberLoad("rain_amounts_home") { RainAmountsRepository.amounts() }
    val d = (load as? Load.Ok)?.value ?: return
    val ev = d.events.firstOrNull() ?: return
    if (ev.stations.isEmpty()) return
    val end = (ev.to ?: ev.from)?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
    if (end != null && end.plusDays(10).isBefore(LocalDate.now())) return
    val top = ev.stations.first()
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(Pw.Card)
            .clickable(role = Role.Button, onClick = onOpen).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Icon(PwIcons.Drop, null, tint = Pw.Link, modifier = Modifier.size(20.dp))
            Text("كميات الأمطار · منخفض ${ev.label}", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
        }
        Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("${top.mm.roundToInt()}", fontSize = 28.sp, fontWeight = FontWeight.Bold, lineHeight = 30.sp)
            Text("ملم أعلى كمية — ", fontSize = 14.sp, modifier = Modifier.padding(bottom = 4.dp))
            RawText(top.name, fontSize = 14.sp, color = Pw.Ink, modifier = Modifier.padding(bottom = 4.dp))
        }
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            ev.stations.drop(1).take(2).forEach { s ->
                Row(Modifier.clip(RoundedCornerShape(50)).background(Pw.Card).padding(horizontal = 10.dp, vertical = 5.dp)) {
                    RawText("${s.name} ${s.mm.roundToInt()}", fontSize = 12.sp, color = Pw.Ink)
                }
            }
            Box(Modifier.clip(RoundedCornerShape(50)).background(Pw.Card).padding(horizontal = 10.dp, vertical = 5.dp)) {
                Text("المعدل ${average(ev.stations)} ملم · ${ev.stations.size} محطة", fontSize = 12.sp)
            }
        }
        Text("كل الكميات والخريطة", color = Pw.Link, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
    }
}

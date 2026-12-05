package ps.weather.ui.screens

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import ps.weather.data.DirectoryRepository
import ps.weather.data.DirectoryRepository.Item
import ps.weather.data.DirectoryRepository.Place
import ps.weather.data.Locator
import ps.weather.ui.components.Load
import ps.weather.ui.components.LoadBox
import ps.weather.ui.components.PillButton
import ps.weather.ui.components.PwIcons
import ps.weather.ui.components.RemoteImage
import ps.weather.ui.components.ScreenHeader
import ps.weather.ui.components.PullRefresh
import ps.weather.ui.components.rememberLoad
import ps.weather.ui.theme.Pw
import java.util.Locale
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.pow
import kotlin.math.tan

private const val ADD_BUSINESS = "https://wa.me/970569104040?text="

private fun open(context: Context, uri: String) {
    runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(uri)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
}

private fun dial(context: Context, phone: String) {
    runCatching { context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + phone.filter { it.isDigit() || it == '+' })).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
}

@Composable
fun DirectoryScreen(onOpen: (Long) -> Unit, onBack: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var query by rememberSaveable { mutableStateOf("") }
    var debounced by rememberSaveable { mutableStateOf("") }
    var cat by rememberSaveable { mutableStateOf<String?>("food") }
    var city by rememberSaveable { mutableStateOf<String?>(null) }
    var openNow by rememberSaveable { mutableStateOf(false) }
    var lat by rememberSaveable { mutableStateOf<Double?>(null) }
    var lon by rememberSaveable { mutableStateOf<Double?>(null) }
    var locating by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(query) { delay(300); debounced = query.trim() }
    // A search covers every category, as on the website.
    val effCat = if (debounced.isNotEmpty()) null else cat

    val (load, refresh) = rememberLoad(effCat, city, debounced, lat, lon, openNow) {
        DirectoryRepository.search(effCat, city, debounced, lat, lon, openNow, 0)
    }
    val more = remember(load) { mutableStateListOf<Item>() }
    var loadingMore by remember(load) { mutableStateOf(false) }

    val locate: () -> Unit = {
        locating = true; message = "جارٍ تحديد موقعك…"
        scope.launch {
            val loc = Locator.current(context)
            locating = false
            if (loc == null) message = "تعذّر تحديد موقعك — فعّل خدمة الموقع وحاول مجدداً"
            else { message = null; lat = loc.latitude; lon = loc.longitude; city = null }
        }
    }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { granted ->
        if (granted.values.any { it }) locate() else message = "لم يُسمح بالوصول إلى موقعك — اسمح بذلك من إعدادات التطبيق"
    }

    PullRefresh(load, refresh) {
        LazyColumn(contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item { ScreenHeader("دليل فلسطين", "مطاعم، محلات، وزارات، شركات وخدمات", onBack) }
            item {
                OutlinedTextField(
                    value = query, onValueChange = { query = it.take(60) },
                    placeholder = { Text("ابحث باسم مطعم، محل، وزارة…") },
                    leadingIcon = { Icon(PwIcons.Search, null, tint = Pw.Muted) },
                    singleLine = true,
                    shape = RoundedCornerShape(16.dp),
                    modifier = Modifier.fillMaxWidth(),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedContainerColor = Pw.Card, unfocusedContainerColor = Pw.Card,
                        focusedBorderColor = Pw.Ink, unfocusedBorderColor = Pw.Border,
                        focusedTextColor = Pw.Ink, unfocusedTextColor = Pw.Ink, cursorColor = Pw.Ink,
                        focusedPlaceholderColor = Pw.Faint, unfocusedPlaceholderColor = Pw.Faint,
                    ),
                )
            }
            if (debounced.isEmpty()) item {
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    DirectoryRepository.CATEGORIES.forEach { c -> PillButton("${c.emoji} ${c.name}", cat == c.id) { cat = c.id } }
                }
            }
            item {
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    PillButton(if (locating) "جارٍ التحديد…" else "📍 قريب مني", lat != null) {
                        if (lat != null) { lat = null; lon = null }
                        else if (!locating) {
                            val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
                                ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
                            if (granted) locate()
                            else permission.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION))
                        }
                    }
                    PillButton("🕒 مفتوح الآن", openNow) { openNow = !openNow }
                    PillButton("كل المدن", city == null && lat == null) { city = null; lat = null; lon = null }
                    DirectoryRepository.CITIES.forEach { (id, name) ->
                        PillButton(name, city == id) { city = id; lat = null; lon = null }
                    }
                }
                message?.let { Text(it, color = if (locating) Pw.Muted else Pw.Red, fontSize = 13.sp, modifier = Modifier.padding(top = 6.dp)) }
            }
            // A featured place booked for this category, at the top of the results.
            if (debounced.isEmpty()) item(key = "ad_$effCat") { ps.weather.ui.components.AdSlot("directory", category = effCat) }
            item {
                LoadBox(load, refresh) { page ->
                    val all = page.items + more
                    Text(
                        if (page.total == 0) "لا توجد نتائج — جرّب كلمة أخرى أو مدينة أخرى" else "${page.total} نتيجة",
                        fontSize = 13.sp, color = Pw.Muted,
                    )
                    all.forEach { PlaceCard(it, showCategory = effCat == null) { onOpen(it.id) } }
                    if (all.size < page.total) {
                        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                            if (loadingMore) CircularProgressIndicator(color = Pw.Link)
                            else PillButton("المزيد", selected = false) {
                                loadingMore = true
                                scope.launch {
                                    runCatching { DirectoryRepository.search(effCat, city, debounced, lat, lon, openNow, all.size) }
                                        .onSuccess { more.addAll(it.value.items) }
                                    loadingMore = false
                                }
                            }
                        }
                    }
                }
            }
            item {
                Column(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(Pw.OkTint).padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text("هل تملك نشاطاً تجارياً؟", fontWeight = FontWeight.Bold, color = Pw.Ink)
                    Text("أضف مطعمك أو محلك أو شركتك مجاناً مع الهاتف وساعات العمل والموقع.", fontSize = 13.sp, color = Pw.Muted)
                    PillButton("أضف نشاطك مجاناً", selected = true) {
                        open(context, ADD_BUSINESS + Uri.encode("مرحباً، أريد إضافة نشاطي إلى دليل فلسطين في تطبيق طقس الوطن:\nالاسم:\nالمدينة:\nالهاتف:\nساعات العمل:"))
                    }
                }
            }
            item {
                Text(
                    "البيانات من خريطة الشارع المفتوحة © OpenStreetMap (ODbL) وويكي بيانات، محفوظة في قاعدة طقس الوطن.",
                    fontSize = 11.sp, color = Pw.Faint,
                )
            }
        }
    }
}

@Composable
private fun PlaceCard(p: Item, showCategory: Boolean, onClick: () -> Unit) {
    val context = LocalContext.current
    val cat = DirectoryRepository.category(p.category)
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(Pw.Card)
            .border(BorderStroke(1.dp, Pw.Line), RoundedCornerShape(20.dp))
            .clickable(role = Role.Button, onClick = onClick).padding(14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Box(Modifier.size(44.dp).clip(RoundedCornerShape(14.dp)).background(Pw.BrandTint), contentAlignment = Alignment.Center) {
            Text(cat?.emoji ?: "📍", fontSize = 20.sp)
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(p.name, fontWeight = FontWeight.Bold, color = Pw.Ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
            val meta = listOfNotNull(
                if (showCategory) cat?.name else null,
                p.kind?.takeIf { it != cat?.name },
                p.locality,
                DirectoryRepository.cityName(p.city),
                p.km?.let { if (it < 1) "${(it * 1000).toInt()} م" else String.format(Locale.US, "%.1f كم", it) },
            ).distinct().joinToString(" · ")
            if (meta.isNotEmpty()) Text(meta, fontSize = 12.sp, color = Pw.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
            p.address?.let { Text(it, fontSize = 12.sp, color = Pw.Faint, maxLines = 1, overflow = TextOverflow.Ellipsis) }
            p.open?.let { OpenBadge(it) }
        }
        p.phone?.let { phone ->
            Box(
                Modifier.size(44.dp).clip(CircleShape).background(Pw.OkTint).clickable(role = Role.Button) { dial(context, phone) },
                contentAlignment = Alignment.Center,
            ) { Icon(PwIcons.Phone, "اتصال", tint = Pw.Ok, modifier = Modifier.size(20.dp)) }
        }
    }
}

@Composable
private fun OpenBadge(open: Boolean) {
    Text(
        if (open) "مفتوح الآن" else "مغلق الآن",
        fontSize = 11.sp, fontWeight = FontWeight.SemiBold,
        color = if (open) Pw.Ok else Pw.Red,
        modifier = Modifier.clip(RoundedCornerShape(8.dp)).background(if (open) Pw.OkTint else Pw.RedTint).padding(horizontal = 8.dp, vertical = 2.dp),
    )
}

private val CUISINE = mapOf(
    "arab" to "عربي", "arabic" to "عربي", "palestinian" to "فلسطيني", "middle_eastern" to "شرق أوسطي",
    "lebanese" to "لبناني", "pizza" to "بيتزا", "burger" to "برغر", "italian" to "إيطالي", "coffee_shop" to "قهوة",
    "shawarma" to "شاورما", "falafel" to "فلافل", "chicken" to "دجاج", "ice_cream" to "بوظة", "sandwich" to "سندويشات",
    "kebab" to "كباب", "grill" to "مشاوي", "barbecue" to "مشاوي", "fish" to "أسماك", "seafood" to "مأكولات بحرية",
    "asian" to "آسيوي", "chinese" to "صيني", "japanese" to "ياباني", "sushi" to "سوشي", "indian" to "هندي",
    "mexican" to "مكسيكي", "american" to "أمريكي", "french" to "فرنسي", "turkish" to "تركي", "syrian" to "سوري",
    "international" to "عالمي", "regional" to "محلي", "fast_food" to "وجبات سريعة", "breakfast" to "فطور",
    "cake" to "كيك", "dessert" to "حلويات", "pastry" to "معجنات", "bakery" to "مخبز", "juice" to "عصائر",
    "steak_house" to "ستيك", "vegetarian" to "نباتي", "hummus" to "حمص", "knafeh" to "كنافة", "tea" to "شاي",
)

private fun cuisineText(raw: String) =
    raw.split(';', ',').map { it.trim().lowercase() }.filter { it.isNotEmpty() }
        .map { CUISINE[it] ?: it.replace('_', ' ') }.distinct().joinToString("، ")

@Composable
fun PlaceScreen(id: Long, onBack: () -> Unit) {
    val context = LocalContext.current
    val (load, refresh) = rememberLoad(id) { DirectoryRepository.place(id) }
    PullRefresh(load, refresh) {
        LazyColumn(contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            item {
                val p = (load as? Load.Ok)?.value
                ScreenHeader(p?.name ?: "دليل فلسطين", p?.let { listOfNotNull(it.kind, it.locality, DirectoryRepository.cityName(it.city)).distinct().joinToString(" · ") }, onBack)
            }
            item {
                LoadBox(load, refresh) { p ->
                    p.open?.let { OpenBadge(it) }
                    if (p.lat != null && p.lon != null) MiniMap(p.lat, p.lon) {
                        open(context, "https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lon}#map=17/${p.lat}/${p.lon}")
                    }
                    PlaceActions(context, p)
                    PlaceDetails(context, p)
                    Row(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).border(BorderStroke(1.dp, Pw.Border), RoundedCornerShape(16.dp))
                            .clickable(role = Role.Button) {
                                open(context, ADD_BUSINESS + Uri.encode("اقتراح تعديل في دليل فلسطين على «${p.name}» (رقم ${p.id}):\n"))
                            }
                            .padding(14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        Icon(PwIcons.Edit, null, tint = Pw.Link, modifier = Modifier.size(20.dp))
                        Text("اقترح تعديلاً أو أضف معلومة ناقصة", color = Pw.Link, fontWeight = FontWeight.SemiBold)
                    }
                    if (p.sources.isNotEmpty()) Text(
                        "المصدر: " + p.sources.map { it.name }.distinct().joinToString("، ") + (if (p.verified) " · ✔ موثّق" else ""),
                        fontSize = 11.sp, color = Pw.Faint,
                        modifier = Modifier.clickable { open(context, p.sources.first().url) },
                    )
                }
            }
        }
    }
}

@Composable
private fun PlaceActions(context: Context, p: Place) {
    val actions = buildList<Triple<ImageVector, String, () -> Unit>> {
        p.phones.firstOrNull()?.let { ph -> add(Triple(PwIcons.Phone, "اتصال") { dial(context, ph) }) }
        val wa = p.whatsapp?.let { DirectoryRepository.whatsappNumber(it) }
            ?: p.phones.firstNotNullOfOrNull { DirectoryRepository.whatsappNumber(it) }
        wa?.let { add(Triple(PwIcons.Share, "واتساب") { open(context, "https://wa.me/$it") }) }
        if (p.lat != null && p.lon != null) add(Triple(PwIcons.Compass, "الاتجاهات") {
            open(context, "https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}")
        })
        p.website?.let { w -> add(Triple(PwIcons.Globe, "الموقع") { open(context, w) }) }
    }
    if (actions.isEmpty()) return
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        actions.forEachIndexed { i, (icon, label, go) ->
            Column(
                Modifier.weight(1f).clip(RoundedCornerShape(16.dp))
                    .background(if (i == 0) Pw.Action else Pw.Card)
                    .border(BorderStroke(1.dp, if (i == 0) Pw.Action else Pw.Border), RoundedCornerShape(16.dp))
                    .clickable(role = Role.Button, onClick = go).padding(vertical = 12.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Icon(icon, null, tint = if (i == 0) Pw.OnAction else Pw.Ink, modifier = Modifier.size(20.dp))
                Text(label, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = if (i == 0) Pw.OnAction else Pw.Ink)
            }
        }
    }
}

@Composable
private fun PlaceDetails(context: Context, p: Place) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(Pw.Card).padding(horizontal = 16.dp, vertical = 6.dp),
    ) {
        @Composable
        fun row(label: String, onClick: (() -> Unit)? = null, content: @Composable () -> Unit) {
            Row(
                Modifier.fillMaxWidth().heightIn(min = 48.dp).let { if (onClick != null) it.clickable(onClick = onClick) else it }.padding(vertical = 10.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Text(label, fontSize = 13.sp, color = Pw.Muted, modifier = Modifier.padding(top = 1.dp).width(86.dp))
                Box(Modifier.weight(1f)) { content() }
            }
        }
        p.address?.let { row("العنوان") { Text(it, color = Pw.Ink, fontSize = 14.sp) } }
        p.phones.forEach { ph ->
            row("الهاتف", { dial(context, ph) }) {
                Text(DirectoryRepository.phoneText(ph), color = Pw.Link, fontSize = 15.sp, fontWeight = FontWeight.SemiBold,
                    style = androidx.compose.ui.text.TextStyle(textDirection = TextDirection.Ltr))
            }
        }
        if (p.hours.isNotEmpty()) row("ساعات العمل") {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                p.hours.forEach { h ->
                    val today = p.today in h.weekdays
                    Row(Modifier.fillMaxWidth()) {
                        Text(h.days, fontSize = 13.sp, color = Pw.Ink, fontWeight = if (today) FontWeight.Bold else FontWeight.Normal, modifier = Modifier.weight(1f))
                        Text(h.text, fontSize = 13.sp, color = Pw.Ink, fontWeight = if (today) FontWeight.Bold else FontWeight.Normal)
                    }
                }
            }
        } else p.hoursText?.let { row("ساعات العمل") { Text(it, color = Pw.Ink, fontSize = 14.sp) } }
        p.cuisine?.let { row("المطبخ") { Text(cuisineText(it), color = Pw.Ink, fontSize = 14.sp) } }
        p.email?.let { e -> row("البريد", { open(context, "mailto:$e") }) { Text(e, color = Pw.Link, fontSize = 14.sp) } }
        p.facebook?.takeIf { it.startsWith("https://") }?.let { f -> row("فيسبوك", { open(context, f) }) { Text("الصفحة على فيسبوك", color = Pw.Link, fontSize = 14.sp) } }
        p.website?.let { w -> row("الموقع", { open(context, w) }) { Text(w.removePrefix("https://").removePrefix("http://").trimEnd('/'), color = Pw.Link, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis) } }
    }
}

/** A small map: OpenStreetMap tiles around the place at zoom 16, with a pin in the middle. */
@Composable
private fun MiniMap(lat: Double, lon: Double, onClick: () -> Unit) {
    val z = 16
    val n = 2.0.pow(z)
    val x = (lon + 180) / 360 * n
    val latR = lat * PI / 180
    val y = (1 - ln(tan(latR) + 1 / cos(latR)) / PI) / 2 * n
    val tx = floor(x).toInt()
    val ty = floor(y).toInt()
    val tile = 128.dp
    BoxWithConstraints(
        Modifier.fillMaxWidth().height(180.dp).clip(RoundedCornerShape(22.dp)).clipToBounds().background(Pw.Card)
            .clickable(role = Role.Button, onClick = onClick),
    ) {
        val cx = maxWidth / 2
        val cy = maxHeight / 2
        for (dx in -2..2) for (dy in -1..1) {
            val left = cx + tile * ((tx + dx) - x).toFloat()
            val top = cy + tile * ((ty + dy) - y).toFloat()
            RemoteImage("https://tile.openstreetmap.org/$z/${tx + dx}/${ty + dy}.png", Modifier.offset(left, top).size(tile), maxSide = 256)
        }
        Box(Modifier.offset(cx - 9.dp, cy - 9.dp).size(18.dp).clip(CircleShape).background(Color.White).padding(3.dp).clip(CircleShape).background(Color(0xFFD7263D)))
        Text(
            "© OpenStreetMap", fontSize = 10.sp, color = Color(0xFF333333),
            modifier = Modifier.align(Alignment.BottomStart).background(Color.White.copy(alpha = 0.8f)).padding(horizontal = 6.dp, vertical = 2.dp),
        )
    }
}

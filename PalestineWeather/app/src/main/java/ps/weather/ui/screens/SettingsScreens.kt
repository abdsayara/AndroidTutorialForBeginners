package ps.weather.ui.screens

import android.content.Context
import android.content.Intent
import android.net.Uri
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import ps.weather.ui.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.app.NotificationManagerCompat
import android.app.Activity
import ps.weather.i18n.I18n
import ps.weather.data.CITIES
import ps.weather.data.City
import ps.weather.data.Prefs
import ps.weather.data.Units
import ps.weather.ui.components.PwIcons
import ps.weather.ui.components.ScreenHeader
import ps.weather.ui.theme.Pw

private const val APP_URL = "https://palestine-weather.vercel.app"
private const val PRIVACY_URL = "https://palestine-weather.vercel.app/privacy"
private const val CONTACT_URL = "https://wa.me/970569104040?text="

private fun openUri(context: Context, uri: String) {
    runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(uri)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
}

/** One row of a settings group: an icon, the name, its current value and an arrow. */
@Composable
private fun SetRow(icon: ImageVector, label: String, value: String = "", valueColor: Color = Pw.Muted, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).clickable(role = Role.Button, onClick = onClick).padding(horizontal = 16.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Icon(icon, null, tint = Pw.Ink, modifier = Modifier.size(22.dp))
        Text(label, fontSize = 16.sp, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
        if (value.isNotEmpty()) Text(value, fontSize = 13.sp, color = valueColor)
        Icon(PwIcons.Forward, null, tint = Pw.Muted, modifier = Modifier.size(18.dp))
    }
}

@Composable
private fun SetGroup(content: @Composable () -> Unit) {
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(Pw.Card)) { content() }
}

/** «المزيد»'s settings: notifications, favourite places and units; then contact, share, rate and privacy. */
@Composable
fun SettingsGroups(prefs: Prefs, onNotifications: () -> Unit, onFavorites: () -> Unit, onUnits: () -> Unit, onLanguage: () -> Unit) {
    val context = LocalContext.current
    val on = NotificationManagerCompat.from(context).areNotificationsEnabled()
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        SetGroup {
            SetRow(PwIcons.Bell, "الإشعارات", if (on) "فعّالة" else "متوقفة", if (on) Color(0xFF3FCF8A) else Pw.Muted, onNotifications)
            HorizontalDivider(color = Pw.Line)
            SetRow(PwIcons.Star, "مواقعي المفضلة", "⁦${prefs.favorites.size}⁩", onClick = onFavorites)
            HorizontalDivider(color = Pw.Line)
            SetRow(PwIcons.Thermometer, "وحدات القياس", "${Units.TEMP[Units.temp]} · ${Units.windUnit()}", onClick = onUnits)
            HorizontalDivider(color = Pw.Line)
            SetRow(PwIcons.Globe, "لغة التطبيق", if (I18n.en) "English" else "العربية", onClick = onLanguage)
        }
        SetGroup {
            SetRow(PwIcons.Phone, "اتصل بنا") { openUri(context, CONTACT_URL + Uri.encode("مرحباً، بخصوص تطبيق طقس الوطن:")) }
            HorizontalDivider(color = Pw.Line)
            SetRow(PwIcons.Share, "مشاركة التطبيق") {
                val send = Intent(Intent.ACTION_SEND).setType("text/plain")
                    .putExtra(Intent.EXTRA_TEXT, "طقس الوطن — طقس كل مدينة وقرية في فلسطين\n$APP_URL")
                runCatching { context.startActivity(Intent.createChooser(send, "مشاركة التطبيق").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            }
            HorizontalDivider(color = Pw.Line)
            SetRow(PwIcons.Star, "تقييم التطبيق") {
                // The store app when there is one, else its page in the browser.
                val pkg = context.packageName
                runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=$pkg")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                    .onFailure { openUri(context, "https://play.google.com/store/apps/details?id=$pkg") }
            }
            HorizontalDivider(color = Pw.Line)
            SetRow(PwIcons.Info, "الخصوصية والأمان") { openUri(context, PRIVACY_URL) }
        }
    }
}

/** «لغة التطبيق»: Arabic or English; the screen is rebuilt in the chosen language. */
@Composable
fun LanguageScreen(onBack: () -> Unit) {
    val context = LocalContext.current
    LazyColumn(contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        item { ScreenHeader("لغة التطبيق", "ستُعرض الواجهة بالإنجليزية. أسماء الأماكن والأخبار تبقى كما هي", onBack) }
        item {
            SetGroup {
                listOf(false to "العربية", true to "English").forEachIndexed { i, (en, label) ->
                    if (i > 0) HorizontalDivider(color = Pw.Line)
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = 56.dp).clickable(role = Role.RadioButton) {
                            if (en != I18n.en) { I18n.setEnglish(context, en); (context as? Activity)?.recreate() }
                        }.padding(horizontal = 16.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(label, fontSize = 16.sp, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
                        if (en == I18n.en) Icon(PwIcons.Check, null, tint = Color(0xFF3FCF8A), modifier = Modifier.size(22.dp))
                    }
                }
            }
        }
    }
}

/** A row of choices: the chosen one white, as a segmented control. */
@Composable
private fun Segment(choices: Map<String, String>, chosen: String, onPick: (String) -> Unit) {
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(50)).background(Color.Black.copy(alpha = 0.16f)).padding(4.dp),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        choices.forEach { (k, v) ->
            val on = k == chosen
            Box(
                Modifier.weight(1f).heightIn(min = 40.dp).clip(RoundedCornerShape(50)).background(if (on) Color.White else Color.Transparent)
                    .clickable(role = Role.RadioButton) { onPick(k) },
                contentAlignment = Alignment.Center,
            ) {
                Text(v, fontSize = 15.sp, fontWeight = if (on) FontWeight.Bold else FontWeight.Normal, color = if (on) Color(0xFF12241B) else Pw.Ink, textAlign = TextAlign.Center)
            }
        }
    }
}

/** «وحدات القياس»: temperature, rain and wind units, for the whole app. */
@Composable
fun UnitsScreen(prefs: Prefs, onBack: () -> Unit) {
    var temp by remember { mutableStateOf(Units.temp) }
    var rain by remember { mutableStateOf(Units.rain) }
    var wind by remember { mutableStateOf(Units.wind) }
    LazyColumn(contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        item { ScreenHeader("وحدات القياس", "تُطبّق على كل الشاشات", onBack) }
        item {
            Column(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(22.dp)).background(Pw.Card).padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                UnitHeading(PwIcons.Thermometer, "درجة الحرارة")
                Segment(Units.TEMP, temp) { temp = it; prefs.setUnit("temp", it) }
                UnitHeading(PwIcons.Drop, "الهطول")
                Segment(Units.RAIN, rain) { rain = it; prefs.setUnit("rain", it) }
                UnitHeading(PwIcons.Wind, "سرعة الرياح")
                Segment(Units.WIND, wind) { wind = it; prefs.setUnit("wind", it) }
            }
        }
    }
}

@Composable
private fun UnitHeading(icon: ImageVector, label: String) {
    Row(Modifier.padding(top = 6.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Icon(icon, null, tint = Pw.Muted, modifier = Modifier.size(20.dp))
        Text(label, fontSize = 14.sp, color = Pw.Muted)
    }
}

/** «مواقعي المفضلة»: the starred cities (first on the cities screen); tap one to open it, the star to remove it. */
@Composable
fun FavoritesScreen(prefs: Prefs, onOpen: (City) -> Unit, onAdd: () -> Unit, onBack: () -> Unit) {
    var favs by remember { mutableStateOf(prefs.favorites) }
    val list = CITIES.filter { it.id in favs }
    LazyColumn(contentPadding = PaddingValues(20.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        item { ScreenHeader("مواقعي المفضلة", "تظهر أولاً في قائمة المدن", onBack) }
        if (list.isEmpty()) item { Text("لا مواقع مفضلة بعد", color = Pw.Muted, modifier = Modifier.padding(vertical = 12.dp)) }
        items(list, key = { it.id }) { c ->
            Row(
                Modifier.fillMaxWidth().heightIn(min = 60.dp).clip(RoundedCornerShape(18.dp)).background(Pw.Card)
                    .clickable(role = Role.Button) { onOpen(c) }.padding(horizontal = 16.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(Modifier.weight(1f)) {
                    Text(c.name, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                    Text(c.region.label, fontSize = 12.sp, color = Pw.Muted)
                }
                Box(
                    Modifier.size(44.dp).clip(RoundedCornerShape(50)).clickable(role = Role.Button) {
                        favs = favs - c.id; prefs.favorites = favs
                    },
                    contentAlignment = Alignment.Center,
                ) { Icon(PwIcons.StarFilled, "إزالة ${c.name} من المفضلة", tint = Color(0xFFFAAE3C), modifier = Modifier.size(22.dp)) }
            }
        }
        item {
            Row(
                Modifier.fillMaxWidth().padding(top = 6.dp).clip(RoundedCornerShape(16.dp)).clickable(role = Role.Button, onClick = onAdd).padding(14.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Icon(PwIcons.Plus, null, tint = Pw.Link, modifier = Modifier.size(20.dp))
                Text("أضف من قائمة المدن (اضغط النجمة)", color = Pw.Link)
            }
        }
    }
}

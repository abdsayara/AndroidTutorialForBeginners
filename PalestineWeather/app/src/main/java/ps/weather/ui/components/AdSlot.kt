package ps.weather.ui.components

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import ps.weather.data.Ad
import ps.weather.data.AdFeed
import ps.weather.data.AdsRepository
import ps.weather.data.City
import ps.weather.ui.theme.Pw

private fun colourOf(s: String?, fallback: Color): Color =
    s?.takeIf { Regex("^#[0-9a-fA-F]{6}$").matches(it) }?.let { Color(android.graphics.Color.parseColor(it)) } ?: fallback

/**
 * The page's ad place ([slot]): a local advertiser's card when one has booked it for this place,
 * else nothing. [home] places stay empty while a serious warning is out.
 */
@Composable
fun AdSlot(slot: String, modifier: Modifier = Modifier, place: City? = AdsRepository.place, category: String? = null, home: Boolean = false) {
    val feed by produceState<AdFeed?>(null) { value = AdsRepository.load() }
    val f = feed ?: return
    if (home && f.quiet) return
    val ad = remember(f, slot, place?.name, category) { AdsRepository.pick(f.ads, slot, place, category) } ?: return
    AdCard(ad, modifier)
}

@Composable
fun AdCard(ad: Ad, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    LaunchedEffect(ad.id) { AdsRepository.count(ad, click = false) }
    val open: (() -> Unit)? = ad.target?.let { t ->
        {
            scope.launch { AdsRepository.count(ad, click = true) }
            runCatching {
                context.startActivity(Intent(if (t.startsWith("tel:")) Intent.ACTION_DIAL else Intent.ACTION_VIEW, Uri.parse(t)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }
        }
    }
    val label = when (ad.kind) { "strip" -> "راعٍ"; "featured" -> "⭐ مميّز"; else -> "إعلان" }
    val shape = RoundedCornerShape(22.dp)
    var m = modifier.fillMaxWidth().clip(shape).background(Pw.Card)
    if (ad.kind == "featured") m = m.border(1.dp, Color(0xB3F5B301), shape)
    if (open != null) m = m.clickable(onClick = open)
    m = m.semantics { contentDescription = if (ad.name.isEmpty()) label else "$label: ${ad.name}" }

    if (ad.pictureOnly && ad.image != null) {
        Box(m) {
            RemoteImage(ad.image, Modifier.fillMaxWidth().heightIn(max = 320.dp), maxSide = 1080, contentScale = androidx.compose.ui.layout.ContentScale.FillWidth)
            Text(
                label, color = Color.White, fontSize = 11.sp,
                modifier = Modifier.padding(8.dp).clip(RoundedCornerShape(50)).background(Color.Black.copy(alpha = 0.55f)).padding(horizontal = 8.dp),
            )
        }
        return
    }

    when (ad.kind) {
        "strip" -> Row(m.padding(horizontal = 14.dp, vertical = 9.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Logo(ad, 34.dp)
            Text(
                listOfNotNull(ad.advertiser?.let { "برعاية $it" } ?: ad.title, ad.body).joinToString(" · "), color = Pw.Ink, fontSize = 13.sp,
                modifier = Modifier.weight(1f), maxLines = 2, overflow = TextOverflow.Ellipsis,
            )
            Label(label)
        }
        "hero" -> Column(m) {
            if (ad.image != null) RemoteImage(ad.image, Modifier.fillMaxWidth().height(150.dp), maxSide = 900)
            else Box(Modifier.fillMaxWidth().height(150.dp).background(colourOf(ad.color, Color(0xFF2F6B2F))), contentAlignment = Alignment.Center) {
                Text(ad.emoji ?: "", fontSize = 60.sp)
            }
            Row(Modifier.padding(horizontal = 14.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Words(ad, label, Modifier.weight(1f))
                if (open != null) Cta(ad.cta)
            }
        }
        else -> Row(m.padding(horizontal = 14.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Logo(ad, 54.dp)
            Words(ad, label, Modifier.weight(1f))
            if (open != null) Cta(ad.cta)
        }
    }
}

@Composable
private fun Logo(ad: Ad, size: Dp) {
    val m = Modifier.size(size).clip(RoundedCornerShape(size / 4))
    if (ad.image != null) RemoteImage(ad.image, m, maxSide = 256)
    else Box(m.background(colourOf(ad.color, Color(0xFF3A5F8F))), contentAlignment = Alignment.Center) {
        Text(ad.emoji ?: ad.name.take(1), fontSize = (size.value / 2).sp, color = Color.White)
    }
}

@Composable
private fun Words(ad: Ad, label: String, modifier: Modifier) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Label(label)
        ad.title?.let { Text(it, color = Pw.Ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis) }
        ad.body?.let { Text(it, color = Pw.Muted, fontSize = 13.sp, lineHeight = 19.sp, maxLines = 2, overflow = TextOverflow.Ellipsis) }
    }
}

@Composable
private fun Label(text: String) {
    Text(
        text, color = Pw.Muted, fontSize = 11.sp,
        modifier = Modifier.border(1.dp, Pw.Line, RoundedCornerShape(50)).padding(horizontal = 8.dp),
    )
}

@Composable
private fun Cta(text: String) {
    Text(
        text, color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.SemiBold,
        modifier = Modifier.clip(RoundedCornerShape(50)).background(Color(0xFF1FA855)).padding(horizontal = 14.dp, vertical = 7.dp),
    )
}

package ps.weather.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.os.Build
import android.provider.MediaStore
import android.text.Layout
import android.text.StaticLayout
import android.text.TextDirectionHeuristics
import android.text.TextPaint
import android.widget.Toast
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import ps.weather.R
import ps.weather.ui.components.RoundIconButton
import ps.weather.ui.components.PwIcons
import java.io.File
import java.time.LocalDate

/** A number or short fact in a tile on the picture: a label above, the value, and an optional line below. */
data class ShareTile(val label: String, val value: String, val sub: String? = null)

/**
 * What a page shares: one 1080×1350 picture in the same frame as the weather card (the brand at
 * the top, the address at the bottom), and a line of text with the page's link.
 */
data class PageShare(
    /** The page's name, in a pill («هذا اليوم عبر السنين»). */
    val kind: String,
    /** The place, or what the picture is about. */
    val title: String,
    val sub: String,
    /** The big figure («−3°», «115»), with a smaller word beside it («ملم»). */
    val big: String? = null,
    val bigUnit: String? = null,
    /** The line under the figure; without a figure it is the headline, drawn large. */
    val headline: String? = null,
    val tiles: List<ShareTile> = emptyList(),
    val text: String? = null,
    val footer: String,
    val colors: IntArray,
    /** The page on the website («history»), for the link. */
    val path: String,
    /** The text that goes with the picture (and is copied by «نسخ النص والرابط»), without the link. */
    val message: String,
) {
    val link get() = "https://$SITE/$path"
    val fullText get() = "$message\n$link"

    companion object {
        const val SITE = "palestine-weather.vercel.app"
        val NIGHT = intArrayOf(0xFF16304F.toInt(), 0xFF2B5A86.toInt(), 0xFF3E7AAE.toInt())
        val RAIN = intArrayOf(0xFF1F4E79.toInt(), 0xFF2F75A8.toInt(), 0xFF5FA2CF.toInt())
        val FARM = intArrayOf(0xFF2E5D3A.toInt(), 0xFF4C8A4F.toInt(), 0xFF86B66A.toInt())
        val WINTER = intArrayOf(0xFF3B4C7A.toInt(), 0xFF5E73A8.toInt(), 0xFF9DB3DA.toInt())
        val SEA = intArrayOf(0xFF0F5A66.toInt(), 0xFF1E8A92.toInt(), 0xFF4FB9B5.toInt())
    }
}

/** Text drawn on a canvas carries no bidi isolation marks (they would show as boxes). */
fun plainText(s: String) = s.replace("⁦", "").replace("⁩", "").replace("⁧", "").replace("⁨", "")

object PageShareCard {
    private const val W = 1080
    private const val H = 1350
    private const val L = 84f
    private const val RE = W - 84f
    private val white = 0xFFFFFFFF.toInt()
    private val bold = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)

    private fun paint(size: Float, color: Int = white, face: Typeface = bold, align: Paint.Align = Paint.Align.RIGHT) =
        TextPaint(Paint.ANTI_ALIAS_FLAG).apply { textSize = size; this.color = color; typeface = face; textAlign = align }

    /** The paint shrunk until [s] fits in [width]. */
    private fun fit(s: String, p: TextPaint, width: Float): TextPaint {
        while (p.measureText(s) > width && p.textSize > 30f) p.textSize -= 4f
        return p
    }

    private fun wrapped(cv: Canvas, s: String, p: TextPaint, top: Float, maxLines: Int): Float {
        val layout = StaticLayout.Builder.obtain(s, 0, s.length, p, (RE - L).toInt())
            .setAlignment(Layout.Alignment.ALIGN_NORMAL)
            .setTextDirection(TextDirectionHeuristics.RTL)
            .setLineSpacing(12f, 1f)
            .setMaxLines(maxLines)
            .setEllipsize(android.text.TextUtils.TruncateAt.END)
            .build()
        cv.save(); cv.translate(L, top); layout.draw(cv); cv.restore()
        return top + layout.height
    }

    fun draw(context: Context, s: PageShare): Bitmap {
        val bmp = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888)
        val cv = Canvas(bmp)
        cv.drawRect(0f, 0f, W.toFloat(), H.toFloat(), Paint().apply {
            shader = LinearGradient(0f, 0f, W * 0.45f, H.toFloat(), s.colors, null, Shader.TileMode.CLAMP)
        })

        // Brand row: the logo on a white tile, then the name.
        cv.drawRoundRect(RectF(RE - 112, 76f, RE, 168f), 24f, 24f, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = white })
        ContextCompat.getDrawable(context, R.drawable.logo)?.apply { setBounds((RE - 102).toInt(), 88, (RE - 10).toInt(), 158); draw(cv) }
        cv.drawText("طقس الوطن", RE - 136, 136f, paint(40f))

        // The page's name in a pill.
        val pill = paint(36f, face = Typeface.DEFAULT)
        val pw = pill.measureText(s.kind) + 56f
        cv.drawRoundRect(RectF(RE - pw, 220f, RE, 286f), 33f, 33f, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0x2EFFFFFF })
        cv.drawText(s.kind, RE - 28f, 266f, pill)

        // What it is about, and the date or place under it.
        cv.drawText(plainText(s.title), RE, 380f, fit(plainText(s.title), paint(80f), RE - L))
        cv.drawText(plainText(s.sub), RE, 436f, fit(plainText(s.sub), paint(36f, 0xD9FFFFFF.toInt(), Typeface.DEFAULT), RE - L))

        var y = 470f
        // The big figure, with its unit on its left.
        if (s.big != null) {
            val big = plainText(s.big)
            val unit = s.bigUnit?.let { plainText(it) }
            val unitPaint = paint(58f)
            val room = RE - L - (unit?.let { unitPaint.measureText(it) + 28f } ?: 0f)
            val bp = fit(big, paint(190f), room)
            y += bp.textSize * 0.95f
            cv.drawText(big, RE, y, bp)
            if (unit != null) cv.drawText(unit, RE - bp.measureText(big) - 28f, y, unitPaint)
            if (s.headline != null) { y += 74f; cv.drawText(plainText(s.headline), RE, y, fit(plainText(s.headline), paint(52f), RE - L)) }
        } else if (s.headline != null) {
            val hp = fit(plainText(s.headline), paint(96f), RE - L)
            y += hp.textSize + 30f
            cv.drawText(plainText(s.headline), RE, y, hp)
        }

        // Tiles: rows of up to four (three when there are five or six).
        if (s.tiles.isNotEmpty()) {
            val perRow = if (s.tiles.size in 5..6 || s.tiles.size == 3) 3 else minOf(4, s.tiles.size)
            val gap = 20f
            val tw = (RE - L - gap * (perRow - 1)) / perRow
            val th = if (s.tiles.any { it.sub != null }) 170f else 140f
            val box = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0x24FFFFFF }
            y += 44f
            s.tiles.chunked(perRow).forEach { row ->
                row.forEachIndexed { i, t ->
                    val x = RE - (i + 1) * tw - i * gap
                    cv.drawRoundRect(RectF(x, y, x + tw, y + th), 28f, 28f, box)
                    cv.drawText(t.label, x + tw / 2, y + 50f, fit(t.label, paint(30f, 0xCCFFFFFF.toInt(), Typeface.DEFAULT, Paint.Align.CENTER), tw - 20f))
                    val v = plainText(t.value)
                    cv.drawText(v, x + tw / 2, y + 112f, fit(v, paint(44f, align = Paint.Align.CENTER), tw - 20f))
                    t.sub?.let { cv.drawText(plainText(it), x + tw / 2, y + 152f, paint(28f, 0xCCFFFFFF.toInt(), Typeface.DEFAULT, Paint.Align.CENTER)) }
                }
                y += th + gap
            }
        }

        // A few lines of text, as long as they fit above the footer.
        if (s.text != null) {
            val tp = paint(40f, face = Typeface.DEFAULT, align = Paint.Align.LEFT)
            val lines = ((H - 170f - (y + 24f)) / (tp.textSize + 22f)).toInt().coerceIn(0, 5)
            if (lines > 0) wrapped(cv, plainText(s.text), tp, y + 24f, lines)
        }

        // Footer: the address.
        cv.drawRect(L, H - 130f, RE, H - 128f, Paint().apply { color = 0x40FFFFFF })
        cv.drawText(PageShare.SITE, L, H - 70f, paint(32f, 0xE6FFFFFF.toInt(), Typeface.DEFAULT, Paint.Align.LEFT))
        cv.drawText(s.footer, RE, H - 70f, paint(32f, 0xE6FFFFFF.toInt(), Typeface.DEFAULT))
        return bmp
    }

    private fun file(context: Context, bmp: Bitmap): File {
        val dir = File(context.cacheDir, "share").apply { mkdirs() }
        return File(dir, "palestine-weather-page.png").also { f -> f.outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) } }
    }

    fun share(context: Context, s: PageShare, bmp: Bitmap) {
        val uri = FileProvider.getUriForFile(context, "${context.packageName}.share", file(context, bmp))
        val send = Intent(Intent.ACTION_SEND).apply {
            type = "image/png"
            putExtra(Intent.EXTRA_STREAM, uri)
            putExtra(Intent.EXTRA_TEXT, s.fullText)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        context.startActivity(Intent.createChooser(send, "مشاركة").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    fun copy(context: Context, s: PageShare) {
        val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        cm.setPrimaryClip(ClipData.newPlainText("طقس الوطن", s.fullText))
        Toast.makeText(context, "نُسخ النص والرابط", Toast.LENGTH_SHORT).show()
    }

    /** Saves the picture to the phone's pictures, in a «طقس الوطن» album (Android 10 and later). */
    fun save(context: Context, bmp: Bitmap): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return false
        val values = ContentValues().apply {
            put(MediaStore.Images.Media.DISPLAY_NAME, "palestine-weather-${System.currentTimeMillis()}.png")
            put(MediaStore.Images.Media.MIME_TYPE, "image/png")
            put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/طقس الوطن")
        }
        val uri = context.contentResolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values) ?: return false
        return runCatching {
            context.contentResolver.openOutputStream(uri)?.use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) } != null
        }.getOrDefault(false).also { ok ->
            Toast.makeText(context, if (ok) "حُفظت الصورة في معرض الصور" else "تعذّر حفظ الصورة", Toast.LENGTH_SHORT).show()
        }
    }
}

/**
 * The share button for a page's header: draws the page's picture and opens a sheet with it, to
 * share it, copy its text and link, or save it. [build] gives null while the page has no data.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PageShareButton(build: () -> PageShare?) {
    val context = LocalContext.current
    var open by remember { mutableStateOf<Pair<PageShare, Bitmap>?>(null) }
    RoundIconButton(PwIcons.Share, "مشاركة", onClick = {
        val s = build() ?: return@RoundIconButton
        open = s to PageShareCard.draw(context, s)
    })
    val shown = open ?: return
    val (s, bmp) = shown
    ModalBottomSheet(onDismissRequest = { open = null }, containerColor = Color.White) {
        Column(
            Modifier.fillMaxWidth().padding(horizontal = 20.dp).padding(bottom = 16.dp).navigationBarsPadding(),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Image(
                bmp.asImageBitmap(), contentDescription = "الصورة التي ستُشارك",
                modifier = Modifier.fillMaxWidth(0.62f).aspectRatio(1080f / 1350f).clip(RoundedCornerShape(14.dp)),
            )
            SheetButton("مشاركة الصورة", primary = true) { PageShareCard.share(context, s, bmp); open = null }
            SheetButton("نسخ النص والرابط") { PageShareCard.copy(context, s); open = null }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) SheetButton("تنزيل الصورة") { PageShareCard.save(context, bmp); open = null }
        }
    }
}

@Composable
private fun SheetButton(label: String, primary: Boolean = false, onClick: () -> Unit) {
    Box(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp))
            .background(if (primary) Color(0xFF1F74B0) else Color(0xFFEEF3F8))
            .clickable(role = Role.Button, onClick = onClick)
            .padding(vertical = 14.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(label, color = if (primary) Color.White else Color(0xFF1F74B0), fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
    }
}

/** «الخميس 10 كانون الأول» for a picture's date line. */
fun shareDate(d: LocalDate = LocalDate.now()) = arabicDate(d)

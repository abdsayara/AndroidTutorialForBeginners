package ps.weather.i18n

import android.content.Context
import org.json.JSONObject

/**
 * The interface language. The app is written in Arabic; in English each piece of text is
 * looked up in assets/i18n_en.json as it is drawn (whole, then phrase by phrase).
 * Place names, news and directory entries that are not in the list stay as they are.
 */
object I18n {
    @Volatile var en: Boolean = false
        private set
    private var dict: Map<String, String> = emptyMap()
    private var phrases: Regex? = null
    private val memo = HashMap<String, String>()
    private val hasAr = Regex("[\\u0600-\\u06FF]")
    private const val L = "\\u0621-\\u065F\\u0671-\\u06D3"
    private val unit = mapOf("دقيقة" to "min", "دقائق" to "min", "د" to "min", "ساعة" to "h", "ساعات" to "h", "س" to "h",
        "يوم" to "day", "أيام" to "days", "يوماً" to "days", "ثانية" to "s")
    private val rules: List<Pair<Regex, (MatchResult) -> String>> = listOf(
        Regex("(\\d+)\\s*م\\s+(فوق|تحت)\\s+(?:مستوى\\s+)?سطح البحر") to { m -> "${m.groupValues[1]} m ${if (m.groupValues[2] == "فوق") "above" else "below"} sea level" },
        Regex("(\\d{1,2}(?::\\d{2})?)\\s*ص(?![$L])") to { m -> "${m.groupValues[1]} AM" },
        Regex("(\\d{1,2}(?::\\d{2})?)\\s*م(?![$L])") to { m -> "${m.groupValues[1]} PM" },
        Regex("(?:منذ|قبل)\\s+(\\d+)\\s*(دقيقة|دقائق|ساعة|ساعات|يوم|أيام|يوماً|ثانية|د|س)(?![$L])") to { m -> "${m.groupValues[1]} ${unit[m.groupValues[2]]} ago" },
        Regex("(?:بعد|خلال)\\s+(\\d+)\\s*(دقيقة|دقائق|ساعة|ساعات|يوم|أيام|يوماً|د|س)(?![$L])") to { m -> "in ${m.groupValues[1]} ${unit[m.groupValues[2]]}" },
        Regex("(\\d+)\\s*(دقيقة|دقائق|ساعة|ساعات|يوماً|أيام|يوم)(?![$L])") to { m -> "${m.groupValues[1]} ${unit[m.groupValues[2]]}" },
        Regex("(\\d+)\\s*س(?![$L])\\s*(\\d+)\\s*د(?![$L])") to { m -> "${m.groupValues[1]}h ${m.groupValues[2]}m" },
    )
    private val andDigit = Regex("(^|[\\s(])و\\s?(?=\\d)")

    fun isEnglish(ctx: Context): Boolean =
        ctx.getSharedPreferences("pw", Context.MODE_PRIVATE).getString("lang", "ar") == "en"

    fun setEnglish(ctx: Context, on: Boolean) {
        ctx.getSharedPreferences("pw", Context.MODE_PRIVATE).edit().putString("lang", if (on) "en" else "ar").apply()
        load(ctx)
    }

    /** Reads the setting, and the English words when they are needed. Cheap to call again. */
    @Synchronized
    fun load(ctx: Context) {
        val want = isEnglish(ctx)
        if (want && dict.isEmpty()) {
            val json = runCatching { ctx.assets.open("i18n_en.json").bufferedReader().use { it.readText() } }.getOrNull()
            if (json != null) {
                val o = JSONObject(json)
                val m = HashMap<String, String>(o.length() * 2)
                o.keys().forEach { k -> m[k] = o.getString(k) }
                dict = m
                val keys = m.keys.filter { it.length > 1 }.sortedByDescending { it.length }
                phrases = Regex("(?<![$L])(?:${keys.joinToString("|") { Regex.escape(it) }})(?![$L])")
            }
        }
        en = want && dict.isNotEmpty()
        synchronized(memo) { memo.clear() }
    }

    /** English for one piece of Arabic interface text; the text itself in Arabic. */
    fun tr(s: String): String {
        if (!en || !hasAr.containsMatchIn(s)) return s
        synchronized(memo) { memo[s]?.let { return it } }
        val core = s.trim()
        val lead = s.substring(0, s.indexOf(core.firstOrNull() ?: ' ').coerceAtLeast(0))
        val trail = s.substring(lead.length + core.length)
        var out = dict[core] ?: dict[core.trimEnd('.', ':', '،')]
        if (out == null) {
            var x = core.map { c -> if (c in '٠'..'٩') '0' + (c - '٠') else c }.joinToString("")
            for ((rx, to) in rules) x = rx.replace(x, to)
            phrases?.let { p -> x = p.replace(x) { m -> dict[m.value] ?: m.value } }
            x = andDigit.replace(x) { m -> "${m.groupValues[1]}and " }
            out = x.replace('،', ',').replace('؛', ';').replace('؟', '?').replace('٪', '%')
        }
        val res = lead + out + trail
        synchronized(memo) { if (memo.size > 4000) memo.clear(); memo[s] = res }
        return res
    }
}

/** Short form of [I18n.tr]. */
fun tr(s: String): String = I18n.tr(s)

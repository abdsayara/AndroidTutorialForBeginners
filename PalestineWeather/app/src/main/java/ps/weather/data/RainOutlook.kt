package ps.weather.data

import org.json.JSONObject
import java.time.LocalDateTime
import kotlin.math.roundToInt

// Rain as several models see it, side by side (the same reading as the website's /api/forecast).
// One model alone can miss rain the others see, or see it hours late; four more for the next day
// and a half, and how many of them agree, give an earlier and more honest warning.

/** The extra models asked, with the names shown. The app's own forecast ("best match") is the fifth. */
val RAIN_MODELS = listOf(
    "ecmwf_ifs025" to "الأوروبي ECMWF",
    "gfs_seamless" to "الأمريكي GFS",
    "icon_seamless" to "الألماني ICON",
    "meteofrance_seamless" to "الفرنسي ARPEGE",
)
const val BEST_MATCH = "best_match"
private const val BEST_MATCH_LABEL = "توقعنا الأساسي"
/** An hour is wet from this much rain (mm); a model "sees rain" from this much over the window. */
private const val WET_MM = 0.2
private const val SEES_MM = 1.0
/** Hours ahead the models are compared over. */
const val OUTLOOK_HOURS = 24

data class ModelRain(
    val id: String,
    val label: String,
    /** Rain each hour of the window (mm), null where the model says nothing. */
    val precip: List<Double?>,
    val total: Double,
    val sees: Boolean,
    val start: LocalDateTime?,
)

data class RainOutlook(
    val times: List<LocalDateTime>,
    val models: List<ModelRain>,
    /** For each hour of the window, how many models see rain in it. */
    val counts: List<Int>,
    val total: Int,
    val agree: Int,
    val from: LocalDateTime? = null,
    val to: LocalDateTime? = null,
    val peak: LocalDateTime? = null,
    val amountMin: Double = 0.0,
    val amountMax: Double = 0.0,
    /** "high", "medium" or "low". */
    val confidence: String = "low",
)

fun rainModelsUrl(lat: Double, lon: Double): String =
    "https://api.open-meteo.com/v1/forecast?latitude=$lat&longitude=$lon&hourly=precipitation" +
        "&models=${RAIN_MODELS.joinToString(",") { it.first }}&forecast_hours=36&timezone=auto"

/** Each model's hourly rain by local time; a model with no numbers at all is left out. */
fun parseRainModels(body: String): List<Triple<String, String, Map<LocalDateTime, Double?>>> {
    val h = JSONObject(body).optJSONObject("hourly") ?: return emptyList()
    val times = h.optJSONArray("time")?.strings().orEmpty().map { LocalDateTime.parse(it) }
    return RAIN_MODELS.mapNotNull { (id, label) ->
        val v = h.optJSONArray("precipitation_$id") ?: return@mapNotNull null
        val values = times.indices.map { i -> v.optDouble(i, Double.NaN).takeIf { !it.isNaN() } }
        if (values.all { it == null }) null else Triple(id, label, times.zip(values).toMap())
    }
}

private fun round1(x: Double) = (x * 10).roundToInt() / 10.0

/** The next day's rain as the models see it together, or null with nothing to compare. */
fun rainOutlook(
    hours: List<HourPoint>,
    models: List<Triple<String, String, Map<LocalDateTime, Double?>>>,
    now: LocalDateTime,
    window: Int = OUTLOOK_HOURS,
): RainOutlook? {
    val hourNow = now.withMinute(0).withSecond(0).withNano(0)
    val next = hours.filter { !it.time.isBefore(hourNow) }.take(window)
    if (next.isEmpty() || models.isEmpty()) return null
    val times = next.map { it.time }
    val all = models + Triple(BEST_MATCH, BEST_MATCH_LABEL, next.associate { it.time to it.precip as Double? })
    val read = all.map { (id, label, byTime) ->
        val precip = times.map { t -> byTime[t]?.let(::round1) }
        val total = round1(precip.sumOf { it ?: 0.0 })
        val wet = times.filterIndexed { i, _ -> (precip[i] ?: 0.0) >= WET_MM }
        val sees = total >= SEES_MM && wet.isNotEmpty()
        ModelRain(id, label, precip, total, sees, if (sees) wet.first() else null)
    }
    val seeing = read.filter { it.sees }
    val counts = times.indices.map { i -> read.count { (it.precip[i] ?: 0.0) >= WET_MM } }
    val base = RainOutlook(times, read, counts, read.size, seeing.size)
    if (seeing.isEmpty()) return base
    val starts = seeing.mapNotNull { it.start }.sorted()
    val mean = times.indices.map { i -> seeing.sumOf { it.precip[i] ?: 0.0 } / seeing.size }
    val share = seeing.size.toDouble() / read.size
    return base.copy(
        from = starts.first(),
        to = starts.last(),
        peak = times[mean.indexOf(mean.max())],
        amountMin = seeing.minOf { it.total },
        amountMax = seeing.maxOf { it.total },
        confidence = if (share >= 0.75) "high" else if (share >= 0.5) "medium" else "low",
    )
}

// ---------------------------------------------------------------- in words

private fun hour12(t: LocalDateTime): String {
    val h = t.hour % 12
    return "${if (h == 0) 12 else h} ${if (t.hour < 12) "ص" else "م"}"
}

private fun dayPartOf(h: Int) = when {
    h < 5 -> "فجراً"; h < 11 -> "صباحاً"; h < 14 -> "ظهراً"; h < 17 -> "بعد الظهر"; h < 20 -> "مساءً"; else -> "ليلاً"
}

/** When an hour falls, said the way people say it: «الليلة», «بعد منتصف الليل», «غداً صباحاً». */
fun whenWords(t: LocalDateTime, now: LocalDateTime): String = when {
    t.toLocalDate() == now.toLocalDate() -> if (t.hour >= 20) "الليلة" else "اليوم ${dayPartOf(t.hour)}"
    // Early hours after an evening: still "tonight" to whoever is about to sleep.
    now.hour >= 15 && t.hour < 5 -> if (t.hour == 0) "قرابة منتصف الليل" else "بعد منتصف الليل"
    else -> "غداً ${dayPartOf(t.hour)}"
}

data class OutlookText(val title: String, val detail: String, val confidence: String, val confidenceShort: String, val confidenceText: String)

private fun num(x: Double) = if (x == x.toLong().toDouble()) x.toLong().toString() else x.toString()

/** The outlook in words, or null when fewer than two models see rain. */
fun outlookText(ol: RainOutlook?, now: LocalDateTime): OutlookText? {
    if (ol == null || ol.agree < 2 || ol.from == null || ol.to == null) return null
    val all = ol.agree == ol.total
    val started = !ol.from.isAfter(now.withMinute(0).withSecond(0).withNano(0))
    val title = if (started) (if (all) "أمطار في هذه الساعات" else "أمطار محتملة في هذه الساعات")
        else "${if (all) "أمطار متوقعة" else "مطر محتمل"} ${whenWords(ol.from, now)}"
    val range = if (ol.from == ol.to) "نحو ${hour12(ol.from)}" else "بين ${hour12(ol.from)} و${hour12(ol.to)}"
    val amount = if (ol.amountMin == ol.amountMax) num(ol.amountMin) else "${num(ol.amountMin)}–${num(ol.amountMax)}"
    return OutlookText(
        title,
        "${ol.agree} من ${ol.total} نماذج ${if (started) "ترى المطر الآن" else "تتوقع بدايته $range"} · نحو $amount ملم",
        ol.confidence,
        when (ol.confidence) { "high" -> "ثقة عالية"; "medium" -> "ثقة متوسطة"; else -> "ثقة منخفضة" },
        when (ol.confidence) {
            "high" -> "ثقة عالية — النماذج متفقة"
            "medium" -> "ثقة متوسطة — النماذج مختلفة في التوقيت"
            else -> "ثقة منخفضة — أغلب النماذج لا ترى مطراً"
        },
    )
}

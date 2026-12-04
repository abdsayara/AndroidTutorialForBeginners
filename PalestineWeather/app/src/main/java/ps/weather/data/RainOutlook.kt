package ps.weather.data

import org.json.JSONObject
import java.time.LocalDateTime
import kotlin.math.roundToInt

// Rain by the majority of three models (the same reading as the website's /api/forecast).
// One model alone can miss rain the others see, or see it hours late. Two more are asked for the
// next day and a half; an hour is rainy when most of the three see rain in it, and the forecast's
// own hours are corrected to match. Which model said what is never shown.

/** The extra models asked. The app's own forecast ("best match") is the third. */
val RAIN_MODELS = listOf("ecmwf_ifs025", "gfs_seamless")
/** An hour is wet from this much rain (mm). */
private const val WET_MM = 0.2
/** Hours ahead the models are compared over. */
const val OUTLOOK_HOURS = 24

/** An hour most models see rain in: how many do, and the middle of their amounts (mm). */
data class MajorityHour(val time: LocalDateTime, val count: Int, val precip: Double)

data class RainOutlook(
    val total: Int,
    val hours: List<MajorityHour>,
    val from: LocalDateTime? = null,
    val to: LocalDateTime? = null,
    val peak: LocalDateTime? = null,
    val amount: Double = 0.0,
    /** "high", "medium" or "low". */
    val confidence: String = "low",
)

fun rainModelsUrl(lat: Double, lon: Double): String =
    "https://api.open-meteo.com/v1/forecast?latitude=$lat&longitude=$lon&hourly=precipitation" +
        "&models=${RAIN_MODELS.joinToString(",")}&forecast_hours=36&timezone=auto"

/** Each model's hourly rain by local time; a model with no numbers at all is left out. */
fun parseRainModels(body: String): List<Map<LocalDateTime, Double?>> {
    val h = JSONObject(body).optJSONObject("hourly") ?: return emptyList()
    val times = h.optJSONArray("time")?.strings().orEmpty().map { LocalDateTime.parse(it) }
    return RAIN_MODELS.mapNotNull { id ->
        val v = h.optJSONArray("precipitation_$id") ?: return@mapNotNull null
        val values = times.indices.map { i -> v.optDouble(i, Double.NaN).takeIf { !it.isNaN() } }
        if (values.all { it == null }) null else times.zip(values).toMap()
    }
}

private fun round1(x: Double) = (x * 10).roundToInt() / 10.0

private fun median(xs: List<Double>): Double {
    val s = xs.sorted()
    return if (s.size % 2 == 1) s[s.size / 2] else (s[s.size / 2 - 1] + s[s.size / 2]) / 2
}

/** The next day's rain by majority, or null with nothing to compare; [RainOutlook.from] is null when no hour has a majority. */
fun rainOutlook(
    hours: List<HourPoint>,
    models: List<Map<LocalDateTime, Double?>>,
    now: LocalDateTime,
    window: Int = OUTLOOK_HOURS,
): RainOutlook? {
    val hourNow = now.withMinute(0).withSecond(0).withNano(0)
    val next = hours.filter { !it.time.isBefore(hourNow) }.take(window)
    if (next.isEmpty() || models.isEmpty()) return null
    val all = models + next.associate { it.time to it.precip as Double? }
    val total = all.size
    val wet = next.mapNotNull { h ->
        val seen = all.mapNotNull { it[h.time] }
        val count = seen.count { it >= WET_MM }
        if (count * 2 > total) MajorityHour(h.time, count, round1(maxOf(WET_MM, median(seen)))) else null
    }
    if (wet.isEmpty()) return RainOutlook(total, wet)
    val amount = round1(wet.sumOf { it.precip })
    val allAgree = wet.count { it.count == total }.toDouble() / wet.size
    return RainOutlook(
        total, wet,
        from = wet.first().time,
        to = wet.last().time,
        peak = wet.maxBy { it.precip }.time,
        amount = amount,
        confidence = if (amount < 1) "low" else if (allAgree >= 0.5) "high" else "medium",
    )
}

private fun rainCode(mm: Double) = if (mm >= 2) 65 else if (mm >= 0.7) 63 else 61

/** One place's hour by majority: the middle of the amounts given, and how many see rain. */
data class MajorityRain(val precip: Double, val count: Int, val total: Int)

fun majorityRain(values: List<Double?>): MajorityRain? {
    val seen = values.filterNotNull().filter { !it.isNaN() }
    if (seen.isEmpty()) return null
    return MajorityRain(round1(median(seen)), seen.count { it >= WET_MM }, seen.size)
}

/** An hour's chance and sky corrected by majority (all three models needed): (probability, code). */
fun correctHour(precipProb: Int, code: Int, m: MajorityRain?): Pair<Int, Int> {
    if (m == null || m.total < 3 || m.count * 2 <= m.total) return precipProb to code
    val prob = minOf(95, (if (m.count == m.total) 85 else 60) + if (m.precip >= 2) 5 else 0)
    return maxOf(precipProb, prob) to (if (code >= 51) code else rainCode(maxOf(WET_MM, m.precip)))
}

/**
 * The forecast's hours corrected by the outlook: where most models see rain, the hour gets their
 * amount, a probability that says so and a rainy sky; the days those hours fall on follow.
 */
fun applyRainMajority(fc: Forecast, ol: RainOutlook?): Forecast {
    if (ol == null || ol.hours.isEmpty()) return fc.copy(rainOutlook = ol)
    val byTime = ol.hours.associateBy { it.time }
    val hours = fc.hours.map { h ->
        val m = byTime[h.time] ?: return@map h
        val prob = minOf(95, (if (m.count == ol.total) 85 else 60) + if (m.precip >= 2) 5 else 0)
        h.copy(precip = m.precip, precipProb = maxOf(h.precipProb, prob), code = if (h.code >= 51) h.code else rainCode(m.precip))
    }
    val touched = ol.hours.map { it.time.toLocalDate() }.toSet()
    val days = fc.days.map { d ->
        if (d.date !in touched) return@map d
        val day = hours.filter { it.time.toLocalDate() == d.date }
        val sum = maxOf(d.precipSum, round1(day.sumOf { it.precip }))
        d.copy(
            precipSum = sum,
            precipProbMax = maxOf(d.precipProbMax, day.maxOfOrNull { it.precipProb } ?: 0),
            code = if (d.code >= 51 || sum < 1) d.code else if (sum >= 5) 63 else 61,
        )
    }
    return fc.copy(hours = hours, days = days, rainOutlook = ol)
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

data class OutlookText(val title: String, val detail: String, val confidence: String, val chance: String)

/** How likely the rain is, said plainly. */
fun chanceWords(confidence: String) = when (confidence) { "high" -> "احتمال عالٍ"; "medium" -> "احتمال متوسط"; else -> "احتمال ضعيف" }

/** The majority's rain in words, or null when no hour has most models seeing rain. */
fun outlookText(ol: RainOutlook?, now: LocalDateTime): OutlookText? {
    if (ol?.from == null || ol.to == null) return null
    val started = !ol.from.isAfter(now.withMinute(0).withSecond(0).withNano(0))
    val sure = ol.confidence == "high"
    val title = if (started) (if (sure) "أمطار في هذه الساعات" else "أمطار محتملة في هذه الساعات")
        else "${if (sure) "أمطار متوقعة" else if (ol.confidence == "low") "زخات خفيفة محتملة" else "مطر محتمل"} ${whenWords(ol.from, now)}"
    val steps = mutableListOf(if (started) "مستمرة الآن" else "تبدأ نحو ${hour12(ol.from)}")
    if (ol.peak != null && ol.peak != ol.from && ol.peak != ol.to) steps += "وتشتد نحو ${hour12(ol.peak)}"
    if (ol.to != ol.from || started) steps += "وتتوقف قرابة ${hour12(ol.to.plusHours(1))}"
    return OutlookText(title, "${steps.joinToString("، ")} · نحو ${num(ol.amount)} ملم", ol.confidence, chanceWords(ol.confidence))
}

private fun num(x: Double) = if (x == x.toLong().toDouble()) x.toLong().toString() else x.toString()

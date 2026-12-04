package ps.weather.data

import java.time.LocalDateTime

// Rain "now" is what the radar sees, not what a model guesses (the same rule as the website):
// a place shows rain at this moment only when the radar has rain over it. The hours ahead stay
// with the forecast and its majority. Without a radar reading the forecast stands as it is.

private fun wetCode(code: Int) = code >= 51
private fun radarCode(level: Int) = if (level >= 3) 65 else if (level == 2) 63 else 61
private const val DRY_CODE = 3
/** The most an hour's rain chance shows while the radar sees no rain over the place or on its way. */
private const val DRY_CHANCE = 30

private fun radarRead(state: String?) = state in setOf("now", "soon", "none", "stable")

/** A city's "now" on the map corrected by the radar: (code, probability). */
fun radarCorrectNow(code: Int, precipProb: Int, state: String?, level: Int): Pair<Int, Int> = when {
    !radarRead(state) -> code to precipProb
    state == "now" -> (if (wetCode(code)) code else radarCode(level)) to maxOf(precipProb, 90)
    else -> (if (wetCode(code)) DRY_CODE else code) to (if (state == "soon") precipProb else minOf(precipProb, DRY_CHANCE))
}

/** The forecast's current reading, this hour, its 15-minute steps and the rain outlook, by the radar. */
fun radarCorrect(fc: Forecast, w: RainWatch?): Forecast {
    if (w == null || !radarRead(w.state)) return fc
    // A picture older than half an hour (a saved answer while offline) says nothing about now.
    if (w.at != null && System.currentTimeMillis() - w.at.toEpochMilli() > 30 * 60_000L) return fc
    val now = fc.currentTime ?: LocalDateTime.now()
    val hour = now.withMinute(0).withSecond(0).withNano(0)
    val raining = w.state == "now"
    val current = fc.current.copy(
        code = when {
            raining -> if (wetCode(fc.current.code)) fc.current.code else radarCode(w.level)
            else -> if (wetCode(fc.current.code)) DRY_CODE else fc.current.code
        },
    )
    val hours = fc.hours.map { h ->
        if (h.time != hour) h
        else if (raining) h.copy(code = if (wetCode(h.code)) h.code else radarCode(w.level), precipProb = maxOf(h.precipProb, 90), precip = maxOf(h.precip, 0.2))
        else h.copy(
            code = if (wetCode(h.code)) DRY_CODE else h.code,
            precip = 0.0,
            precipProb = if (w.state == "soon") h.precipProb else minOf(h.precipProb, DRY_CHANCE),
        )
    }
    if (raining) return fc.copy(current = current, hours = hours)
    // Dry until the radar's rain arrives (all of it with none on its way).
    val until = if (w.state == "soon") now.plusMinutes(w.minutes.toLong()) else LocalDateTime.MAX
    val minutely = fc.minutely.map { if (it.time.isBefore(until)) it.copy(precip = 0.0) else it }
    // The rain outlook no longer starts with this hour.
    val ol = fc.rainOutlook?.let { o ->
        if (o.from == null || o.from.isAfter(hour)) o
        else {
            val left = o.hours.filter { it.time.isAfter(hour) }
            if (left.isEmpty()) RainOutlook(o.total, emptyList())
            else o.copy(
                hours = left, from = left.first().time, peak = left.maxBy { it.precip }.time,
                amount = (left.sumOf { it.precip } * 10).let { Math.round(it) / 10.0 },
            )
        }
    }
    return fc.copy(current = current, hours = hours, minutely = minutely, rainOutlook = ol)
}

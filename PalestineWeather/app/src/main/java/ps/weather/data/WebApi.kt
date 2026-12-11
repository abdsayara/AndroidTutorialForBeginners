package ps.weather.data

import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant

// Roads, the detailed bulletin, the daily reports and the weather stations come from the
// Palestine Weather web API, the same one the website uses, so the app and the site show
// the same thing and phones don't each scrape the sources.

private const val API = PlacesRepository.API

private fun JSONObject.str(key: String): String? = if (isNull(key)) null else optString(key).takeIf { it.isNotBlank() }
private fun JSONObject.num(key: String): Double? = if (isNull(key) || !has(key)) null else optDouble(key).takeIf { !it.isNaN() }
private fun <T> JSONArray.list(f: (JSONObject) -> T): List<T> = List(length()) { f(getJSONObject(it)) }

// ---------------------------------------------------------------- roads

enum class RoadStatus(val label: String, val rank: Int) {
    UNKNOWN("لا أخبار", 0), OPEN("سالك", 1), BUSY("أزمة", 2), CRISIS("أزمة خانقة", 3), CLOSED("مغلق", 4);

    companion object {
        fun of(s: String?) = when (s) {
            "open" -> OPEN; "busy" -> BUSY; "crisis" -> CRISIS; "closed" -> CLOSED; else -> UNKNOWN
        }
    }
}

data class Checkpoint(
    val id: String,
    val name: String,
    val city: String?,
    val lat: Double?,
    val lon: Double?,
    val into: RoadStatus,
    val out: RoadStatus,
    val status: RoadStatus,
    val at: Instant?,
    val note: String? = null,
)

data class Roads(val checkpoints: List<Checkpoint>, val cities: List<String>, val anySource: Boolean)

object RoadsRepository {
    suspend fun roads(): Fetched<Roads> = Http.get("$API/roads", "roads").map { body ->
        val d = JSONObject(body).getJSONObject("data")
        val cps = d.getJSONArray("checkpoints").list { o ->
            Checkpoint(
                id = o.getString("id"), name = o.getString("name"), city = o.str("city"),
                lat = o.num("lat"), lon = o.num("lon"),
                into = RoadStatus.of(o.str("into")), out = RoadStatus.of(o.str("out")),
                status = RoadStatus.of(o.str("status")),
                at = o.str("at")?.let { runCatching { Instant.parse(it) }.getOrNull() },
                note = o.str("note"),
            )
        }
        val cities = d.optJSONArray("cities")?.list { it.getString("name") } ?: cps.mapNotNull { it.city }.distinct()
        val ok = d.optJSONArray("sources")?.list { it.optBoolean("ok") }?.any { it } ?: cps.isNotEmpty()
        Roads(cps, cities, ok)
    }
}

// ---------------------------------------------------------------- the detailed bulletin

data class BulletinDay(val day: String, val text: String)

/** The detailed bulletin's days, and the «شو نلبس بكرا؟» advice from the same page. */
data class Bulletin(val days: List<BulletinDay>, val wear: String?)

/** "الثلاثاء 10/11/2026" → that date, or null when the day has no date. */
fun bulletinDate(day: String): java.time.LocalDate? {
    // The site writes day/month/year, and sometimes year/month/day.
    Regex("(\\d{4})[/.\\-](\\d{1,2})[/.\\-](\\d{1,2})").find(day)?.destructured?.let { (y, m, d) ->
        return runCatching { java.time.LocalDate.of(y.toInt(), m.toInt(), d.toInt()) }.getOrNull()
    }
    return Regex("(\\d{1,2})[/.\\-](\\d{1,2})[/.\\-](\\d{4})").find(day)?.destructured?.let { (d, m, y) ->
        runCatching { java.time.LocalDate.of(y.toInt(), m.toInt(), d.toInt()) }.getOrNull()
    }
}

object BulletinRepository {
    suspend fun bulletin(): Fetched<Bulletin> = Http.get("$API/bulletin", "bulletin").map { body ->
        val d = JSONObject(body).getJSONObject("data")
        val today = java.time.LocalDate.now(java.time.ZoneId.of("Asia/Hebron"))
        Bulletin(
            d.getJSONArray("days").list { BulletinDay(it.optString("day"), it.optString("text")) }
                .filter { it.text.isNotBlank() }
                // A day's bulletin goes away once that day is over, even from the offline copy.
                .filter { bulletinDate(it.day)?.isBefore(today) != true },
            d.str("wear"),
        )
    }
}

/** «رسالة المتنبئ الجوي» from طقس الوطن, while it is today's (it is old when it says «اليوم الأربعاء» on another day). */
object ForecasterRepository {
    private val days = listOf("احد", "اثنين", "ثلاثاء", "اربعاء", "خميس", "جمعه", "سبت")
    private val todayRe = Regex("اليوم\\s+(?:ال)?(احد|اثنين|ثلاثاء|اربعاء|خميس|جمعه|سبت)")

    fun fresh(text: String, date: java.time.LocalDate = java.time.LocalDate.now(java.time.ZoneId.of("Asia/Hebron"))): Boolean {
        val folded = text.replace(Regex("[أإآ]"), "ا").replace('ة', 'ه').replace(Regex("[\\u064B-\\u0652]"), "")
        val m = todayRe.find(folded) ?: return true
        return days.indexOf(m.groupValues[1]) == date.dayOfWeek.value % 7
    }

    suspend fun message(): Fetched<String?> = Http.get("$API/forecaster", "forecaster").map { body ->
        val d = JSONObject(body).getJSONObject("data")
        d.str("text")?.takeIf { d.optBoolean("fresh") && fresh(it) }
    }
}

// ---------------------------------------------------------------- daily reports

data class ReportItem(val id: Int, val title: String, val excerpt: String?, val tag: String?, val date: String?, val image: String?)

data class ReportArticle(val id: Int, val title: String, val date: String?, val tag: String?, val image: String?, val html: String)

object ReportsRepository {
    suspend fun list(): Fetched<List<ReportItem>> = Http.get("$API/reports", "reports").map { body ->
        JSONObject(body).getJSONArray("data").list { o ->
            ReportItem(o.getInt("id"), o.optString("title"), o.str("excerpt"), o.str("tag"), o.str("date"), o.str("image"))
        }
    }

    suspend fun article(id: Int): Fetched<ReportArticle> = Http.get("$API/report?id=$id", "report_$id").map { body ->
        val o = JSONObject(body).getJSONObject("data")
        ReportArticle(o.getInt("id"), o.optString("title"), o.str("date"), o.str("tag"), o.str("image"), o.optString("html"))
    }
}

// ---------------------------------------------------------------- weather stations

data class StationNow(
    val temp: Double?, val feelsLike: Double?, val high: Double?, val highAt: Instant?, val low: Double?, val lowAt: Instant?,
    val humidity: Double?, val wind: Double?, val gust: Double?, val windDir: Double?,
    val rain: Double?, val seasonalRain: Double?, val pressure: Double?, val pressureTrend: String?, val at: Instant?,
    val unitTemp: String, val unitWind: String, val unitRain: String, val unitPressure: String,
)

data class Station(val id: String, val name: String, val now: StationNow?)

object StationsRepository {
    private fun inst(s: String?) = s?.let { runCatching { Instant.parse(it) }.getOrNull() }

    suspend fun stations(): Fetched<List<Station>> = Http.get("$API/stations", "stations").map { body ->
        JSONObject(body).getJSONArray("data").list { o ->
            val n = o.optJSONObject("now")
            Station(
                o.getString("id"), o.optString("name"),
                n?.let {
                    StationNow(
                        it.num("temp"), it.num("feelsLike"), it.num("high"), inst(it.str("highAt")), it.num("low"), inst(it.str("lowAt")),
                        it.num("humidity"), it.num("wind"), it.num("gust"), it.num("windDir"),
                        it.num("rain"), it.num("seasonalRain"), it.num("pressure"), it.str("pressureTrend"),
                        inst(it.str("updated")),
                        it.optJSONObject("units")?.str("temp") ?: "°C", it.optJSONObject("units")?.str("wind") ?: "كم/س",
                        it.optJSONObject("units")?.str("rain") ?: "ملم", it.optJSONObject("units")?.str("pressure") ?: "مليبار",
                    )
                },
            )
        }
    }
}

// ---------------------------------------------------------------- rain on its way (the radar)

/**
 * The radar's reading for a place: state is "now", "soon" (in [minutes]), "none", "off" (no
 * recent picture) or "stable" (settled weather: not read). [level] 1 light, 2 moderate, 3 heavy.
 */
data class RainWatch(
    val state: String,
    val minutes: Int,
    val level: Int,
    val at: Instant?,
    /** When rain on its way arrives. */
    val eta: Instant? = null,
    /** Where the rain comes from («الغرب») and how fast (km/h), when its movement is known. */
    val from: String? = null,
    val speed: Int = 0,
    /** The radar's reading for the nearest listed cities. */
    val nearby: List<NearbyRain> = emptyList(),
    /** Light rain at a front's tail, which comes and goes on the radar. */
    val tail: Boolean = false,
    /** With rain falling now: minutes until it clears (0 unknown)… */
    val clears: Int = 0,
    /** …and the next rain after the break: in [nextMinutes] (0 none), at [nextEta]. */
    val nextMinutes: Int = 0,
    val nextEta: Instant? = null,
    /** Rain on its way to a place it rained on a little earlier: a break between showers. */
    val lull: Boolean = false,
    /** Rain on its way that has been dying out (or keeps vanishing before it gets here): a weak chance. */
    val weak: Boolean = false,
    val nextWeak: Boolean = false,
) {
    val wet: Boolean get() = state == "now" || state == "soon"
}

data class NearbyRain(val name: String, val state: String, val minutes: Int, val eta: Instant?, val weak: Boolean = false) {
    val wet: Boolean get() = state == "now" || state == "soon"
}

private fun JSONObject.instant(k: String): Instant? =
    optString(k).takeIf { it.isNotBlank() && it != "null" }?.let { runCatching { Instant.parse(it) }.getOrNull() }

object RainWatchRepository {
    suspend fun watch(lat: Double, lon: Double): RainWatch? = runCatching {
        val body = Http.get("$API/nowcast?lat=${"%.2f".format(java.util.Locale.US, lat)}&lon=${"%.2f".format(java.util.Locale.US, lon)}", "nowcast_${"%.2f".format(java.util.Locale.US, lat)}_${"%.2f".format(java.util.Locale.US, lon)}").value
        val d = JSONObject(body).getJSONObject("data")
        val m = d.optJSONObject("motion")
        val near = d.optJSONArray("nearby")
        RainWatch(
            d.optString("state"), d.optInt("minutes"), d.optInt("level"), d.instant("at"), d.instant("eta"),
            m?.optString("from")?.takeIf { it.isNotBlank() }, m?.optInt("speed") ?: 0,
            if (near == null) emptyList() else List(near.length()) { i ->
                near.getJSONObject(i).let { NearbyRain(it.optString("name"), it.optString("state"), it.optInt("minutes"), it.instant("eta"), it.optBoolean("weak")) }
            },
            tail = d.optBoolean("tail"), clears = d.optInt("clears"), lull = d.optBoolean("lull"),
            nextMinutes = d.optJSONObject("next")?.optInt("minutes") ?: 0, nextEta = d.optJSONObject("next")?.instant("eta"),
            weak = d.optBoolean("weak"), nextWeak = d.optJSONObject("next")?.optBoolean("weak") ?: false,
        )
    }.getOrNull()
}

// ---------------------------------------------------------------- alerts across Palestine

/** The website's current alerts for all of Palestine (rain, frost, heat, wind, quakes), as history records. */
object ServerAlerts {
    suspend fun fetch(): List<AlertRecord> = Http.get("$API/alerts", "alerts_server").value.let { body ->
        JSONObject(body).getJSONArray("data").list { o ->
            val type = when (o.optString("type")) {
                "rain" -> AlertType.RAIN; "frost" -> AlertType.FROST; "heat" -> AlertType.HEAT
                "wind" -> AlertType.WIND; "quake" -> AlertType.QUAKE; else -> null
            }
            val level = when (o.optString("level")) { "high" -> AlertLevel.HIGH; "warn" -> AlertLevel.WARN; else -> AlertLevel.INFO }
            type?.let {
                AlertRecord("srv_${o.optString("key")}", it, level, o.optString("title"), o.optString("body"), "فلسطين", o.optLong("time", System.currentTimeMillis()))
            }
        }.filterNotNull()
    }
}

// ---------------------------------------------------------------- live satellite pictures

/** One kind of satellite picture: its thumbnail, and a picture for each time (the last is the newest). */
data class SatLayer(val id: String, val title: String, val hint: String, val thumb: String, val frames: List<String>)

/** The pictures of the region: the box they cover (west, south, east, north) and the times of the frames. */
data class Satellite(val bbox: List<Double>, val times: List<Instant>, val layers: List<SatLayer>)

object SatelliteRepository {
    suspend fun satellite(): Fetched<Satellite> = Http.get("$API/satellite", "satellite").map { body ->
        val d = JSONObject(body).getJSONObject("data")
        val bbox = d.getJSONArray("bbox").let { a -> List(a.length()) { a.getDouble(it) } }
        val times = d.getJSONArray("times").let { a -> List(a.length()) { Instant.parse(a.getString(it)) } }
        Satellite(
            bbox, times,
            d.getJSONArray("layers").list { o ->
                val f = o.getJSONArray("frames")
                SatLayer(o.getString("id"), o.optString("title"), o.optString("hint"), o.getString("thumb"), List(f.length()) { f.getString(it) })
            },
        )
    }
}

// ---------------------------------------------------------------- observed pictures for the map

/** One picture of a frame: where it is, how strongly to draw it, and whether it is lightning (lit up). */
data class MapPicture(val url: String, val alpha: Float, val glow: Boolean)

/**
 * The pictures behind the map's moving layers (the rain radar, the satellite clouds, the lightning):
 * the box they cover (west, south, east, north), whether rows follow the web-map projection
 * (the radar) or plain degrees (the satellite), and one frame per time, oldest first.
 */
data class MapImagery(val bbox: List<Double>, val mercator: Boolean, val times: List<Instant>, val frames: List<List<MapPicture>>)

/** One lightning strike: where, and how many minutes ago (0 the newest picture). */
data class Strike(val lat: Double, val lon: Double, val age: Int)
/** The last hour's lightning strikes, newest first; [at] the newest picture's time. */
data class Lightning(val at: Instant, val strikes: List<Strike>)

object LightningRepository {
    suspend fun recent(): Fetched<Lightning> = Http.get("$API/lightning", "lightning").map { body ->
        val d = JSONObject(body).getJSONObject("data")
        val a = d.getJSONArray("strikes")
        Lightning(
            Instant.parse(d.getString("at")),
            List(a.length()) { i -> a.getJSONArray(i).let { Strike(it.getDouble(0), it.getDouble(1), it.getInt(2)) } },
        )
    }
}

object ImageryRepository {
    /** The website's address without its /api part, for pictures it passes through. */
    private val SITE = API.removeSuffix("/api")

    suspend fun imagery(layer: String): Fetched<MapImagery> = Http.get("$API/imagery?layer=$layer", "imagery_$layer").map { body ->
        val d = JSONObject(body).getJSONObject("data")
        val bbox = d.getJSONArray("bbox").let { a -> List(a.length()) { a.getDouble(it) } }
        val times = d.getJSONArray("times").let { a -> List(a.length()) { Instant.parse(a.getString(it)) } }
        val frames = d.getJSONArray("frames").let { fs ->
            List(fs.length()) { i ->
                fs.getJSONArray(i).list { p ->
                    val url = p.getString("url")
                    MapPicture(if (url.startsWith("/")) SITE + url else url, p.optDouble("alpha", 1.0).toFloat(), p.optBoolean("glow"))
                }
            }
        }
        MapImagery(bbox, d.optBoolean("mercator"), times, frames)
    }
}

// ---------------------------------------------------------------- IMS models' rain

/** A day's rain in the IMS models (ICON-IL, COSMO-IL, ECMWF): how many of them see rain, of how many, and their median (mm). */
data class ImsRainDay(val date: java.time.LocalDate, val wet: Int, val of: Int, val mm: Double)

/** A 6-hour window in the IMS models, local time [start, end): how many see rain (0.5 mm or more), of how many. */
data class ImsWindow(val start: java.time.LocalDateTime, val end: java.time.LocalDateTime, val wet: Int, val of: Int)

data class ImsRain(val days: List<ImsRainDay>, val windows: List<ImsWindow>)

object ImsRainRepository {
    /** The IMS models' rain for a place, read by our server off their 6-hour rain maps. */
    suspend fun fetch(lat: Double, lon: Double): ImsRain =
        Http.get("$API/ims-rain?lat=${"%.2f".format(java.util.Locale.US, lat)}&lon=${"%.2f".format(java.util.Locale.US, lon)}", "imsrain_${"%.2f".format(java.util.Locale.ROOT, lat)}_${"%.2f".format(java.util.Locale.ROOT, lon)}").value.let { body ->
            val d = JSONObject(body).getJSONObject("data")
            ImsRain(
                d.getJSONArray("days").list { x ->
                    ImsRainDay(java.time.LocalDate.parse(x.getString("date")), x.getInt("wet"), x.getInt("of"), x.optDouble("mm", 0.0))
                },
                (d.optJSONArray("windows") ?: JSONArray()).list { x ->
                    ImsWindow(java.time.LocalDateTime.parse(x.getString("start")), java.time.LocalDateTime.parse(x.getString("end")), x.getInt("wet"), x.getInt("of"))
                },
            )
        }
}

/**
 * The forecast's days weighed with the IMS models (the same rule as the website's): where most of
 * them see rain the day gets a rain probability and amount that say so and a rainy sky; where one
 * of them does, at least 40%. Dry IMS days leave the day as it was.
 */
fun blendImsRain(fc: Forecast, ims: List<ImsRainDay>): Forecast {
    if (ims.isEmpty()) return fc
    val byDate = ims.associateBy { it.date }
    return fc.copy(days = fc.days.map { d ->
        val m = byDate[d.date] ?: return@map d
        when {
            m.wet * 2 > m.of -> {
                val prob = if (m.of == 1) 60 else if (m.wet == m.of) 80 else 65
                val sum = maxOf(d.precipSum, m.mm)
                d.copy(
                    precipProbMax = maxOf(d.precipProbMax, prob),
                    precipSum = sum,
                    code = if (d.code >= 51 || sum < 1) d.code else if (sum >= 5) 63 else 61,
                )
            }
            m.wet > 0 -> d.copy(precipProbMax = maxOf(d.precipProbMax, 40))
            else -> d
        }
    })
}

// ---------------------------------------------------------------- rain amounts

/** One station's total: for a spell, or for the season with [n] the spells it reported. */
data class RainStation(val name: String, val gov: String, val mm: Double, val lat: Double?, val lon: Double?, val n: Int = 1)

data class RainSpell(val id: String, val label: String, val from: String?, val to: String?, val stations: List<RainStation>)

data class RainAmounts(val events: List<RainSpell>, val season: List<RainStation>)

/** The reporters' approved totals (the website's /api/rain-amounts): station, governorate and millimetres only. */
object RainAmountsRepository {
    private fun station(o: JSONObject) = RainStation(
        name = o.getString("name"), gov = o.optString("gov"), mm = o.optDouble("mm", 0.0),
        lat = o.num("lat"), lon = o.num("lon"), n = o.optInt("n", 1),
    )

    suspend fun amounts(): Fetched<RainAmounts> = Http.get("$API/rain-amounts", "rain_amounts").map { body ->
        val d = JSONObject(body).getJSONObject("data")
        RainAmounts(
            events = d.getJSONArray("events").list { e ->
                RainSpell(e.getString("id"), e.optString("label"), e.str("from"), e.str("to"), e.getJSONArray("stations").list(::station))
            },
            season = d.optJSONArray("season")?.list(::station) ?: emptyList(),
        )
    }
}

/** One hour of ECMWF, GFS and ICON read together (each value their middle one), from our server. */
data class ModelHour(
    val time: java.time.LocalDateTime, val temp: Double?, val feels: Double?, val humidity: Double?, val precip: Double?,
    val code: Int?, val wind: Double?, val windDir: Double?, val visibility: Double?, val pressure: Double?, val uv: Double?,
)

/** One day of the three models together: the high, the low, the strongest wind and the UV. */
data class ModelDay(val date: java.time.LocalDate, val max: Double?, val min: Double?, val windMax: Double?, val uvMax: Double?)

data class ModelForecast(val hours: List<ModelHour>, val days: List<ModelDay>)

object HourlyModelsRepository {
    /** The fortnight, hour by hour and day by day, of the three models together. */
    suspend fun fetch(lat: Double, lon: Double): ModelForecast {
        val la = "%.2f".format(java.util.Locale.US, lat)
        val lo = "%.2f".format(java.util.Locale.US, lon)
        return Http.get("$API/models?lat=$la&lon=$lo", "models_${la}_$lo").value.let { body ->
            val d = JSONObject(body).getJSONObject("data")
            fun JSONObject.n(k: String) = optDouble(k, Double.NaN).takeIf { !it.isNaN() }
            ModelForecast(
                d.getJSONArray("hours").list { x ->
                    ModelHour(
                        java.time.LocalDateTime.parse(x.getString("time")), x.n("temp"), x.n("feels"), x.n("humidity"), x.n("precip"),
                        x.n("code")?.toInt(), x.n("wind"), x.n("windDir"), x.n("visibility"), x.n("pressure"), x.n("uv"),
                    )
                },
                d.getJSONArray("days").list { x ->
                    ModelDay(java.time.LocalDate.parse(x.getString("date")), x.n("max"), x.n("min"), x.n("windMax"), x.n("uvMax"))
                },
            )
        }
    }
}

/**
 * The forecast from the three models (the same rules as the website's): the hours from now on take
 * their middle values (the chance of rain and day or night stay); the days their high, low, wind and
 * UV; and now is read off the hours either side of the time.
 */
fun overlayModels(fc: Forecast, models: ModelForecast, now: java.time.LocalDateTime): Forecast {
    val byTime = models.hours.associateBy { it.time }
    val from = now.withMinute(0).withSecond(0).withNano(0)
    val hours = fc.hours.map { h ->
        val m = byTime[h.time]
        if (m == null || h.time.isBefore(from)) h
        else h.copy(
            temp = m.temp ?: h.temp, feels = m.feels ?: h.feels, humidity = m.humidity ?: h.humidity,
            precip = m.precip ?: h.precip, code = m.code ?: h.code, wind = m.wind ?: h.wind,
            visibility = m.visibility ?: h.visibility, pressure = m.pressure ?: h.pressure, uv = m.uv ?: h.uv,
        )
    }
    val byDate = models.days.associateBy { it.date }
    val days = fc.days.map { d ->
        val m = byDate[d.date] ?: return@map d
        d.copy(max = m.max ?: d.max, min = m.min ?: d.min, windMax = m.windMax ?: d.windMax, uvMax = m.uvMax ?: d.uvMax)
    }
    var current = fc.current
    val a = byTime[from]
    if (a != null) {
        val b = byTime[from.plusHours(1)] ?: a
        val f = now.minute / 60.0
        fun mix(x: Double?, y: Double?): Double? = if (x == null) y else if (y == null) x else Math.round((x + (y - x) * f) * 10) / 10.0
        val near = if (f < 0.5) a else b
        current = current.copy(
            temp = mix(a.temp, b.temp) ?: current.temp,
            apparent = mix(a.feels, b.feels) ?: current.apparent,
            humidity = mix(a.humidity, b.humidity)?.let { Math.round(it).toInt() } ?: current.humidity,
            windSpeed = mix(a.wind, b.wind) ?: current.windSpeed,
            windDirection = near.windDir?.toInt() ?: current.windDirection,
            code = near.code ?: current.code,
        )
    }
    return fc.copy(current = current, hours = hours, days = days)
}

/**
 * The forecast's hours weighed with the IMS models' 6-hour windows (the same rule as the website's):
 * inside a window most of them see rain in, at least 60% (80% when all do); where one does, 30%.
 */
fun blendImsHours(fc: Forecast, windows: List<ImsWindow>): Forecast {
    if (windows.isEmpty()) return fc
    return fc.copy(hours = fc.hours.map { h ->
        val w = windows.firstOrNull { !h.time.isBefore(it.start) && h.time.isBefore(it.end) }
        if (w == null || w.wet == 0) return@map h
        val prob = if (w.wet * 2 > w.of) (if (w.wet == w.of) 80 else 60) else 30
        if (prob > h.precipProb) h.copy(precipProb = prob) else h
    })
}

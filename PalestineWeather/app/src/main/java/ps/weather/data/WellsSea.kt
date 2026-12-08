package ps.weather.data

import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate
import java.time.temporal.ChronoUnit
import kotlin.math.max
import kotlin.math.min

// «بئري» and «البحر»: both from the web API, so the app and the site agree.

private const val API = PlacesRepository.API
private fun JSONObject.str(k: String): String? = if (!has(k) || isNull(k)) null else optString(k).takeIf { it.isNotBlank() }
private fun JSONObject.num(k: String): Double? = if (!has(k) || isNull(k)) null else optDouble(k).takeIf { !it.isNaN() }
private fun <T> JSONArray.list(f: (JSONObject) -> T): List<T> = List(length()) { f(getJSONObject(it)) }

// ---------------------------------------------------------------- the well

/** The home's rainwater well, kept on this phone. [cap] null: the size is not known. [setAt]: when [level] was set. */
data class Well(
    val area: Int = 150,
    val cap: Int? = 80,
    val level: Double = 0.5,
    val people: Int = 5,
    val roof: String = "concrete",
    val use: String = "all",
    val setAt: String = LocalDate.now().toString(),
) {
    fun toJson(): String = JSONObject().put("area", area).put("cap", cap ?: JSONObject.NULL).put("level", level).put("people", people)
        .put("roof", roof).put("use", use).put("setAt", setAt).toString()

    companion object {
        fun fromJson(s: String): Well? = runCatching {
            val o = JSONObject(s)
            Well(o.getInt("area"), o.num("cap")?.toInt(), o.optDouble("level", 0.5), o.optInt("people", 5), o.optString("roof", "concrete"), o.optString("use", "all"), o.optString("setAt", LocalDate.now().toString()))
        }.getOrNull()

        val AREAS = listOf(80, 100, 150, 200)
        val CAPS = listOf(40, 60, 80, 100)
        val LEVELS = linkedMapOf(0.0 to "فارغ", 0.25 to "ربع", 0.5 to "نصف", 0.75 to "ثلاثة أرباع", 1.0 to "ممتلئ")
        val ROOFS = linkedMapOf("concrete" to "باطون", "tile" to "قرميد", "zinc" to "زينكو")
        val USES = linkedMapOf("all" to "كل شيء", "some" to "بعض الاستعمالات", "little" to "الحديقة والطوارئ")
        /** What reaches the well of the rain on the roof, and what a person draws each day (litres). */
        val KEEP = mapOf("concrete" to 0.8, "tile" to 0.85, "zinc" to 0.9)
        val PER_PERSON = mapOf("all" to 100, "some" to 50, "little" to 20)
    }
}

data class WellSpell(val label: String, val from: String?, val to: String?, val mm: Double, val station: String?)
data class WellNext(val from: String?, val to: String?, val min: Double, val max: Double)
data class WellRain(val today: String, val seasonStart: String, val spells: List<WellSpell>, val next: WellNext?, val normal: Int?)

/** The tank's arithmetic, as on the website. */
data class WellState(
    val vol: Double?, val pct: Int?, val lasts: Int?, val last: Pair<WellSpell, Double>?,
    val spells: List<Pair<WellSpell, Double>>, val season: Double, val seasonMm: Double, val normal: Double?,
    val nextLo: Double?, val nextHi: Double?, val after: Int?,
)

fun wellState(w: Well, d: WellRain): WellState {
    val keep = Well.KEEP[w.roof] ?: 0.8
    fun gain(mm: Double) = mm * w.area * keep / 1000
    val spells = d.spells.map { it to gain(it.mm) }
    val since = spells.filter { (s, _) -> (s.from ?: s.to ?: "") >= w.setAt }
    val perDay = w.people * (Well.PER_PERSON[w.use] ?: 50)
    val days = runCatching { max(0L, ChronoUnit.DAYS.between(LocalDate.parse(w.setAt), LocalDate.parse(d.today))) }.getOrDefault(0L)
    val used = perDay * days / 1000.0
    val gathered = since.sumOf { it.second }
    val vol = w.cap?.let { c -> min(c.toDouble(), max(0.0, w.level * c + gathered - used)) }
    val lo = d.next?.let { gain(it.min) }
    val hi = d.next?.let { gain(it.max) }
    return WellState(
        vol = vol, pct = vol?.let { (it / w.cap!! * 100).toInt() }, lasts = vol?.let { if (perDay > 0) (it * 1000 / perDay).toInt() else null },
        last = spells.firstOrNull(), spells = spells, season = spells.sumOf { it.second }, seasonMm = d.spells.sumOf { it.mm },
        normal = d.normal?.let { gain(it.toDouble()) }, nextLo = lo, nextHi = hi,
        after = if (vol != null && lo != null && hi != null) (min(w.cap!!.toDouble(), vol + (lo + hi) / 2) / w.cap * 100).toInt() else null,
    )
}

// ---------------------------------------------------------------- the sea

data class SeaSpot(val id: String, val name: String)
data class SeaNow(val wave: Double, val waveDir: Double?, val wind: Int?, val dir: String, val gust: Int?, val sst: Double?)
data class SeaBest(val date: String, val from: String, val to: String, val wave: Double, val wind: Int)
data class SeaDay(val date: String, val waveMin: Double, val waveMax: Double, val wind: Int?, val dir: String, val state: String, val sunrise: String?, val sunset: String?)
data class SeaPoint(val time: String, val wave: Double)
data class Sea(
    val spots: List<SeaSpot>, val spot: SeaSpot, val km: Int?, val now: SeaNow,
    val todayMin: Double, val todayMax: Double, val state: String, val calms: String?, val boats: String, val swim: String,
    val best: SeaBest?, val chart: List<SeaPoint>, val days: List<SeaDay>,
)

object WellsSeaRepository {
    private fun ll(v: Double) = "%.2f".format(java.util.Locale.US, v)

    suspend fun wells(lat: Double, lon: Double): Fetched<WellRain> =
        Http.get("$API/wells?lat=${ll(lat)}&lon=${ll(lon)}", "wells_${ll(lat)}_${ll(lon)}").map { body ->
            val d = JSONObject(body).getJSONObject("data")
            WellRain(
                today = d.getString("today"), seasonStart = d.getString("seasonStart"),
                spells = d.getJSONArray("spells").list { WellSpell(it.optString("label"), it.str("from"), it.str("to"), it.optDouble("mm", 0.0), it.str("station")) },
                next = d.optJSONObject("next")?.let { WellNext(it.str("from"), it.str("to"), it.optDouble("min", 0.0), it.optDouble("max", 0.0)) },
                normal = d.num("normal")?.toInt(),
            )
        }

    /** A chosen beach ([spot]), or the one nearest the place. */
    suspend fun sea(spot: String?, lat: Double, lon: Double): Fetched<Sea> {
        val q = if (spot != null) "spot=$spot" else "lat=${ll(lat)}&lon=${ll(lon)}"
        return Http.get("$API/sea?$q", "sea_${spot ?: "${ll(lat)}_${ll(lon)}"}").map { body ->
            val d = JSONObject(body).getJSONObject("data")
            val a = d.getJSONObject("advice")
            val n = a.getJSONObject("now")
            val t = a.getJSONObject("today")
            fun spotOf(o: JSONObject) = SeaSpot(o.getString("id"), o.getString("name"))
            Sea(
                spots = d.getJSONArray("spots").list(::spotOf), spot = spotOf(d.getJSONObject("spot")), km = d.num("km")?.toInt(),
                now = SeaNow(n.optDouble("wave", 0.0), n.num("waveDir"), n.num("wind")?.toInt(), n.optString("dir"), n.num("gust")?.toInt(), n.num("sst")),
                todayMin = t.optDouble("waveMin", 0.0), todayMax = t.optDouble("waveMax", 0.0), state = t.optString("state", "calm"),
                calms = a.str("calms"), boats = a.optString("boats"), swim = a.optString("swim"),
                best = a.optJSONObject("best")?.let { SeaBest(it.getString("date"), it.getString("from"), it.getString("to"), it.optDouble("wave", 0.0), it.optInt("wind")) },
                chart = d.getJSONArray("chart").list { SeaPoint(it.getString("time"), it.optDouble("wave", 0.0)) },
                days = d.getJSONArray("days").list {
                    SeaDay(it.getString("date"), it.optDouble("waveMin", 0.0), it.optDouble("waveMax", 0.0), it.num("wind")?.toInt(), it.optString("dir"), it.optString("state", "calm"), it.str("sunrise"), it.str("sunset"))
                },
            )
        }
    }
}

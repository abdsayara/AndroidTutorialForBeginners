package ps.weather.data

import org.json.JSONArray
import org.json.JSONObject

// «الطاقة الشمسية» and «المواسم الشعبية»: both worked out by the web API (per kilowatt of panels,
// and per city for the folk seasons), so the app and the site agree.

private const val API = PlacesRepository.API
private fun JSONObject.str(k: String): String? = if (!has(k) || isNull(k)) null else optString(k).takeIf { it.isNotBlank() }
private fun JSONObject.num(k: String): Double? = if (!has(k) || isNull(k)) null else optDouble(k).takeIf { !it.isNaN() }
private fun <T> JSONArray.list(f: (JSONObject) -> T): List<T> = List(length()) { f(getJSONObject(it)) }

/** The home's panels, kept on this phone: kW, facing (s/se/sw/ew/unknown), tilt (flat/normal/steep). */
data class SolarSystem(
    val kw: Double = 5.0,
    val facing: String = "s",
    val tilt: String = "normal",
    val battery: Boolean = false,
    val price: Double? = 0.55,
) {
    fun toJson(): String = JSONObject().put("kw", kw).put("facing", facing).put("tilt", tilt).put("battery", battery)
        .put("price", price ?: JSONObject.NULL).toString()

    companion object {
        fun fromJson(s: String): SolarSystem? = runCatching {
            val o = JSONObject(s)
            SolarSystem(o.getDouble("kw"), o.optString("facing", "s"), o.optString("tilt", "normal"), o.optBoolean("battery"), o.num("price"))
        }.getOrNull()

        val FACING = linkedMapOf("s" to "جنوب", "se" to "جنوب شرقي", "sw" to "جنوب غربي", "ew" to "شرق–غرب", "unknown" to "لا أعرف")
        val TILT = linkedMapOf("flat" to "مسطّحة", "normal" to "عادي (20–30°)", "steep" to "مائل جداً")
        val TILT_DEG = mapOf("flat" to 5, "normal" to 25, "steep" to 40)
        val SIZES = listOf(2.0, 3.0, 5.0, 7.5, 10.0)
    }
}

data class SolarBest(val from: String, val to: String, val peak: Double)
data class SolarDay(val date: String, val kwh: Double, val clear: Int?, val code: Int?, val best: SolarBest?)
data class SolarHour(val time: String, val kw: Double)
data class SolarForecast(val hours: List<SolarHour>, val days: List<SolarDay>)

data class SeasonNormal(val max: Int, val min: Int, val rain: Int, val wet: Int)
data class SeasonCold(val t: Int, val date: String)
data class SeasonPast(val year: Int, val rain: Double, val complete: Boolean, val coldest: SeasonCold?)
data class SeasonNow(val day: Int, val rain: Double, val normalSoFar: Double, val coming: Double, val coldest: SeasonCold?)
data class FolkSeason(
    val id: String, val name: String, val icon: String, val short: String, val about: String,
    val sayings: List<String>, val tips: List<String>, val extra: Boolean,
    val startDate: String, val endDate: String, val length: Int, val startsIn: Int?,
    val normal: SeasonNormal?, val last: SeasonPast?, val now: SeasonNow?,
)
data class FolkSeasons(val today: String, val current: String?, val next: String?, val place: String?, val seasons: List<FolkSeason>)

object SolarSeasonsRepository {
    suspend fun solar(lat: Double, lon: Double, s: SolarSystem): Fetched<SolarForecast> {
        val facing = if (s.facing == "unknown") "s" else s.facing
        val la = "%.2f".format(java.util.Locale.US, lat)
        val lo = "%.2f".format(java.util.Locale.US, lon)
        return Http.get("$API/solar?lat=$la&lon=$lo&facing=$facing&tilt=${s.tilt}", "solar_${la}_${lo}_${facing}_${s.tilt}").map { body ->
            val d = JSONObject(body).getJSONObject("data")
            SolarForecast(
                hours = d.getJSONArray("hours").list { SolarHour(it.getString("time"), it.optDouble("kw", 0.0)) },
                days = d.getJSONArray("days").list { o ->
                    SolarDay(
                        o.getString("date"), o.optDouble("kwh", 0.0), o.num("clear")?.toInt(), o.num("code")?.toInt(),
                        o.optJSONObject("best")?.let { b -> SolarBest(b.getString("from"), b.getString("to"), b.optDouble("peak", 0.0)) },
                    )
                },
            )
        }
    }

    private fun cold(o: JSONObject?) = o?.let { SeasonCold(it.getInt("t"), it.getString("date")) }

    suspend fun seasons(lat: Double, lon: Double): Fetched<FolkSeasons> {
        val la = "%.2f".format(java.util.Locale.US, lat)
        val lo = "%.2f".format(java.util.Locale.US, lon)
        return Http.get("$API/seasons?lat=$la&lon=$lo", "seasons_${la}_$lo").map { body ->
            val d = JSONObject(body).getJSONObject("data")
            FolkSeasons(
                today = d.getString("today"), current = d.str("current"), next = d.str("next"),
                place = d.optJSONObject("place")?.str("name"),
                seasons = d.getJSONArray("seasons").list { o ->
                    FolkSeason(
                        id = o.getString("id"), name = o.getString("name"), icon = o.optString("icon"), short = o.optString("short"),
                        about = o.optString("about"),
                        sayings = o.optJSONArray("sayings")?.let { a -> List(a.length()) { a.getString(it) } } ?: emptyList(),
                        tips = o.optJSONArray("tips")?.let { a -> List(a.length()) { a.getString(it) } } ?: emptyList(),
                        extra = o.optBoolean("extra"),
                        startDate = o.getString("startDate"), endDate = o.getString("endDate"), length = o.getInt("length"),
                        startsIn = o.num("startsIn")?.toInt(),
                        normal = o.optJSONObject("normal")?.let { SeasonNormal(it.getInt("max"), it.getInt("min"), it.getInt("rain"), it.getInt("wet")) },
                        last = o.optJSONObject("last")?.let { SeasonPast(it.getInt("year"), it.optDouble("rain", 0.0), it.optBoolean("complete"), cold(it.optJSONObject("coldest"))) },
                        now = o.optJSONObject("now")?.let {
                            SeasonNow(it.getInt("day"), it.optDouble("rain", 0.0), it.optDouble("normalSoFar", 0.0), it.optDouble("coming", 0.0), cold(it.optJSONObject("coldest")))
                        },
                    )
                },
            )
        }
    }
}

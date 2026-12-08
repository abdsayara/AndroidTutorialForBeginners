package ps.weather.data

import org.json.JSONArray
import org.json.JSONObject

// «هذا اليوم عبر السنين»: worked out by the web API from the ERA5 archive since 1950, so the app
// and the site agree.

private fun JSONObject.str(k: String): String? = if (!has(k) || isNull(k)) null else optString(k).takeIf { it.isNotBlank() }
private fun JSONObject.int(k: String): Int? = if (!has(k) || isNull(k)) null else optDouble(k).takeIf { !it.isNaN() }?.toInt()
private fun JSONObject.dbl(k: String): Double? = if (!has(k) || isNull(k)) null else optDouble(k).takeIf { !it.isNaN() }
private fun <T> JSONArray.list(f: (JSONObject) -> T): List<T> = List(length()) { f(getJSONObject(it)) }

data class HistDay(val max: Int, val min: Int, val rain: Int, val icon: String, val word: String)
data class HistRecord(val year: Int, val value: Int)
data class HistYear(val year: Int, val max: Int, val rain: Int, val icon: String, val word: String)
data class HistSeason(val total: Int, val normal: Int?, val last: Int?, val sinceKind: String?, val sinceYear: Int?)
data class HistNotable(val kind: String, val icon: String, val since: Int?, val year: Int?, val rain: Int?, val max: Int?, val word: String?)

data class History(
    val date: String, val place: String?, val firstYear: Int?, val lastYear: Int?,
    val today: HistDay?, val normalMax: Int?, val normalMin: Int?, val anomaly: Int?,
    val rankCold: Int?, val rankWarm: Int?, val percentile: Int?,
    val warm: HistRecord?, val cold: HistRecord?, val wet: HistRecord?, val snowCount: Int, val snowLast: Int?,
    val rainyShare: Int?, val chart: List<Pair<Int, Int>>, val trend: Double?, val recent: List<HistYear>,
    val season: HistSeason?, val notable: HistNotable?,
)

object HistoryRepository {
    private const val API = PlacesRepository.API
    private fun rec(o: JSONObject?) = o?.let { HistRecord(it.getInt("year"), it.getInt("value")) }

    suspend fun history(lat: Double, lon: Double): Fetched<History> {
        val la = "%.2f".format(java.util.Locale.US, lat)
        val lo = "%.2f".format(java.util.Locale.US, lon)
        return Http.get("$API/history?lat=$la&lon=$lo", "history_${la}_$lo").map { body ->
            val d = JSONObject(body).getJSONObject("data")
            val r = d.getJSONObject("records")
            val snow = r.optJSONObject("snow")
            History(
                date = d.getString("date"), place = d.optJSONObject("place")?.str("name"),
                firstYear = d.int("firstYear"), lastYear = d.int("lastYear"),
                today = d.optJSONObject("today")?.let { HistDay(it.getInt("max"), it.getInt("min"), it.optInt("rain"), it.optString("icon"), it.optString("word")) },
                normalMax = d.optJSONObject("normal")?.int("max"), normalMin = d.optJSONObject("normal")?.int("min"),
                anomaly = d.int("anomaly"),
                rankCold = d.optJSONObject("rank")?.int("cold"), rankWarm = d.optJSONObject("rank")?.int("warm"),
                percentile = d.int("percentile"),
                warm = rec(r.optJSONObject("warm")), cold = rec(r.optJSONObject("cold")), wet = rec(r.optJSONObject("wet")),
                snowCount = snow?.optInt("count") ?: 0, snowLast = snow?.int("last"),
                rainyShare = d.int("rainyShare"),
                chart = d.optJSONArray("chart")?.list { it.getInt("year") to it.getInt("max") } ?: emptyList(),
                trend = d.dbl("trend"),
                recent = d.optJSONArray("recent")?.list { HistYear(it.getInt("year"), it.getInt("max"), it.optInt("rain"), it.optString("icon"), it.optString("word")) } ?: emptyList(),
                season = d.optJSONObject("season")?.let {
                    val s = it.optJSONObject("since")
                    HistSeason(it.getInt("total"), it.int("normal"), it.int("last"), s?.str("kind"), s?.int("year"))
                },
                notable = d.optJSONObject("notable")?.let {
                    HistNotable(it.getString("kind"), it.optString("icon"), it.int("since"), it.int("year"), it.int("rain"), it.int("max"), it.str("word"))
                },
            )
        }
    }
}

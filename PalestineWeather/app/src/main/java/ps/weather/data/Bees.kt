package ps.weather.data

import org.json.JSONArray
import org.json.JSONObject

// «النحّال»: worked out by the web API (/api/bees), so the app and the site agree.

private fun JSONObject.int(k: String): Int? = if (!has(k) || isNull(k)) null else optDouble(k).takeIf { !it.isNaN() }?.toInt()
private fun <T> JSONArray.list(f: (JSONObject) -> T): List<T> = List(length()) { f(getJSONObject(it)) }

data class BeeHour(val h: Int, val flight: String)
data class BeeToday(val date: String, val max: Int?, val rain: Double, val wind: Int?, val hours: List<BeeHour>, val headline: String)
data class BeeInspect(val date: String, val from: String, val to: String, val temp: Int?, val wind: Int?, val code: Int, val status: String)
data class BeeDay(val date: String, val word: String, val code: Int, val max: Int?, val flight: String)
data class BeeWarning(val kind: String, val text: String)
data class BeeFlower(val name: String, val icon: String, val value: Int, val line: String, val weeks: Int?)
data class Bees(
    val today: BeeToday, val inspect: BeeInspect?, val week: List<BeeDay>, val warnings: List<BeeWarning>,
    val forage: List<BeeFlower>, val next: BeeFlower?, val tipMonth: String, val tip: String,
)

object BeesRepository {
    private const val API = PlacesRepository.API

    suspend fun bees(lat: Double, lon: Double): Fetched<Bees> {
        val la = "%.2f".format(java.util.Locale.US, lat)
        val lo = "%.2f".format(java.util.Locale.US, lon)
        return Http.get("$API/bees?lat=$la&lon=$lo", "bees_${la}_$lo").map { body ->
            val d = JSONObject(body).getJSONObject("data")
            val t = d.getJSONObject("today")
            val f = d.getJSONObject("forage")
            fun flower(o: JSONObject) = BeeFlower(o.getString("name"), o.optString("icon"), o.optInt("value"), o.optString("line"), o.int("weeks"))
            Bees(
                today = BeeToday(t.getString("date"), t.int("max"), t.optDouble("rain", 0.0), t.int("wind"),
                    t.getJSONArray("hours").list { BeeHour(it.getInt("h"), it.getString("flight")) }, t.getString("headline")),
                inspect = d.optJSONObject("inspect")?.let {
                    BeeInspect(it.getString("date"), it.getString("from"), it.getString("to"), it.int("temp"), it.int("wind"), it.optInt("code"), it.optString("status"))
                },
                week = d.getJSONArray("week").list { BeeDay(it.getString("date"), it.getString("word"), it.optInt("code"), it.int("max"), it.getString("flight")) },
                warnings = d.getJSONArray("warnings").list { BeeWarning(it.getString("kind"), it.getString("text")) },
                forage = f.getJSONArray("now").list(::flower),
                next = f.optJSONObject("next")?.let(::flower),
                tipMonth = d.getJSONObject("tip").getString("month"), tip = d.getJSONObject("tip").getString("text"),
            )
        }
    }
}

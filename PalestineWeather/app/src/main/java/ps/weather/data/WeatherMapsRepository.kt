package ps.weather.data

import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant

/** «خرائط الطقس»: the Israel Meteorological Service's forecast and observation maps, as our server serves them. */
object WeatherMapsRepository {
    private const val SITE = "https://palestine-weather.vercel.app"

    data class Step(val from: Double, val color: Long)
    data class Legend(val title: String, val unit: String, val steps: List<Step>)
    data class Frame(val time: String, val url: String)
    data class Layer(val id: String, val name: String, val legend: String, val frames: List<Frame>)
    data class RainFrame(val time: String, val maps: Map<String, String>)
    data class Rain(val run: String?, val frames: List<RainFrame>, val models: List<Pair<String, String>>, val cropTop: Float)
    data class Synoptic(val id: String, val name: String, val time: String, val url: String, val cropTop: Float, val cropBottom: Float)
    data class Maps(
        val run: String?, val bbox: List<Double>, val layers: List<Layer>, val rain: Rain?,
        val synoptic: List<Synoptic>, val legends: Map<String, Legend>,
    )

    data class Station(
        val lat: Double, val lon: Double, val temp: Double?, val rh: Double?, val wind: Double?, val gust: Double?,
        val rain24h: Double?, val day: Double?, val season: Double?, val percent: Double?,
    )
    data class Obs(
        val time: String?, val stations: List<Station>, val rainDate: String?, val seasonStart: String?,
        val gauges: List<Station>, val legends: Map<String, Legend>,
        /** Our own weather stations' rain: today's (since midnight) and the season's. */
        val ours: List<OurStation> = emptyList(),
    )
    data class OurStation(val name: String, val lat: Double, val lon: Double, val today: Double?, val season: Double?)

    private fun abs(u: String) = if (u.startsWith("/")) SITE + u else u
    private fun JSONObject.dbl(k: String): Double? = if (!has(k) || isNull(k)) null else optDouble(k).takeIf { !it.isNaN() }
    private fun JSONObject.str(k: String): String? = if (!has(k) || isNull(k)) null else optString(k).takeIf { it.isNotBlank() }
    private fun <T> JSONArray?.list(f: (JSONObject) -> T): List<T> = if (this == null) emptyList() else List(length()) { f(getJSONObject(it)) }

    private fun legends(o: JSONObject?): Map<String, Legend> = buildMap {
        o?.keys()?.forEach { k ->
            val l = o.getJSONObject(k)
            put(k, Legend(l.optString("title"), l.optString("unit"), l.optJSONArray("steps").list {
                Step(it.optDouble("from"), 0xFF000000 or it.optString("color").removePrefix("#").toLong(16))
            }))
        }
    }

    suspend fun maps(): Fetched<Maps> = Http.get("${PlacesRepository.API}/weather-maps", "weather_maps").map { body ->
        val d = JSONObject(body).getJSONObject("data")
        val fc = d.getJSONObject("forecast")
        val bbox = fc.getJSONArray("bbox").let { a -> List(a.length()) { a.getDouble(it) } }
        val rain = d.optJSONObject("rain")?.let { r ->
            val models = r.optJSONArray("models")
            Rain(
                r.str("run"),
                r.optJSONArray("frames").list { f ->
                    val m = f.getJSONObject("maps")
                    RainFrame(f.optString("time"), buildMap { m.keys().forEach { put(it, abs(m.getString(it))) } })
                },
                if (models == null) emptyList() else List(models.length()) { models.getJSONArray(it).let { p -> p.getString(0) to p.getString(1) } },
                r.optDouble("cropTop", 0.045).toFloat(),
            )
        }
        Maps(
            fc.str("run"), bbox,
            fc.optJSONArray("layers").list { l ->
                Layer(l.optString("id"), l.optString("name"), l.optString("legend"), l.optJSONArray("frames").list { Frame(it.optString("time"), abs(it.optString("url"))) })
            },
            rain?.takeIf { it.frames.isNotEmpty() },
            d.optJSONArray("synoptic").list {
                Synoptic(it.optString("id"), it.optString("name"), it.optString("time"), abs(it.optString("url")), it.optDouble("cropTop").toFloat(), it.optDouble("cropBottom").toFloat())
            },
            legends(d.optJSONObject("legends")),
        )
    }

    suspend fun observations(): Fetched<Obs> = Http.get("${PlacesRepository.API}/weather-obs", "weather_obs").map { body ->
        val d = JSONObject(body).getJSONObject("data")
        val now = d.optJSONObject("now")
        val rain = d.optJSONObject("rain")
        Obs(
            now?.str("time"),
            now?.optJSONArray("stations").list {
                Station(it.optDouble("lat"), it.optDouble("lon"), it.dbl("temp"), it.dbl("rh"), it.dbl("wind"), it.dbl("gust"), it.dbl("rain24h"), null, null, null)
            },
            rain?.str("date"), rain?.str("seasonStart"),
            rain?.optJSONArray("stations").list {
                Station(it.optDouble("lat"), it.optDouble("lon"), null, null, null, null, null, it.dbl("day"), it.dbl("season"), it.dbl("percent"))
            },
            legends(d.optJSONObject("legends")),
            d.optJSONArray("ours").list { OurStation(it.optString("name"), it.optDouble("lat"), it.optDouble("lon"), it.dbl("today"), it.dbl("season")) },
        )
    }

    /** One row of «جدول ECMWF»: every six hours; rain in mm (the six hours', and since the first row), heights in decametres. */
    data class EcRow(
        val time: Instant, val t2m: Double?, val t850: Double?, val pressure: Double?, val rh: Double?, val rh700: Double?,
        val rain: Double?, val total: Double?, val h500: Double?, val thick: Double?,
    )

    /** A model's table (`ecmwf` or `gfs`) for a place, every six hours for a week. */
    suspend fun modelTable(model: String, lat: Double, lon: Double): Fetched<List<EcRow>> {
        val q = "lat=${"%.3f".format(java.util.Locale.US, lat)}&lon=${"%.3f".format(java.util.Locale.US, lon)}"
        return Http.get("${PlacesRepository.API}/model-table?model=$model&$q", "table_$model").map { body ->
            JSONObject(body).getJSONObject("data").optJSONArray("rows").list {
                EcRow(
                    Instant.parse(it.getString("time")), it.dbl("t2m"), it.dbl("t850"), it.dbl("pressure"), it.dbl("rh"), it.dbl("rh700"),
                    it.dbl("rain"), it.dbl("total"), it.dbl("h500"), it.dbl("thick"),
                )
            }
        }
    }
}

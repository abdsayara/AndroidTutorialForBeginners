package ps.weather.data

import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder

// «مزرعتي»: one farmer's land and crops, kept on the phone only, and the website's reading of
// the next day and a half for them (frost at the plants, heat, wind, heavy rain, field work).

data class FarmCrop(val crop: String, val system: String)

data class Farm(val name: String, val lat: Double, val lon: Double, val topo: String, val crops: List<FarmCrop>) {
    fun toJson(): String = JSONObject()
        .put("name", name).put("lat", lat).put("lon", lon).put("topo", topo)
        .put("crops", JSONArray(crops.map { JSONObject().put("crop", it.crop).put("system", it.system) }))
        .toString()

    /** The query for /api/farm. */
    fun query(): String {
        fun enc(s: String) = URLEncoder.encode(s, "UTF-8")
        return "lat=$lat&lon=$lon&topo=${enc(topo)}&crops=${enc(crops.joinToString(",") { "${it.crop}.${it.system}" })}&name=${enc(name)}"
    }

    companion object {
        fun fromJson(s: String): Farm? = runCatching {
            val o = JSONObject(s)
            val a = o.getJSONArray("crops")
            Farm(
                o.getString("name"), o.getDouble("lat"), o.getDouble("lon"), o.getString("topo"),
                List(a.length()) { a.getJSONObject(it).let { c -> FarmCrop(c.getString("crop"), c.getString("system")) } },
            )
        }.getOrNull()
    }
}

// ---------------------------------------------------------------- the catalogue

data class FarmOption(val id: String, val label: String, val hint: String)
data class FarmSystem(val id: String, val label: String, val short: String)
data class FarmCropDef(val id: String, val name: String, val category: String, val limit: Double, val systems: List<String>)
data class FarmCatalog(
    val topography: List<FarmOption>,
    val systems: List<FarmSystem>,
    val categories: List<Pair<String, String>>,
    val crops: List<FarmCropDef>,
) {
    fun crop(id: String) = crops.firstOrNull { it.id == id }
    fun systemShort(id: String) = systems.firstOrNull { it.id == id }?.short ?: id
}

// ---------------------------------------------------------------- the reading

data class FarmHazard(val type: String, val level: String, val title: String, val text: String)
data class FarmCurve(val crop: String, val limit: Double, val points: List<Pair<String, Double>>)
data class FarmCropState(val name: String, val systemLabel: String, val state: String, val steps: List<String>, val note: String?)
data class FarmWork(val key: String, val title: String, val status: String, val pill: String, val headline: String, val whenText: String)
data class FarmNotice(val key: String, val type: String, val title: String, val body: String)
data class FarmReport(
    val checkedAt: String,
    val hazards: List<FarmHazard>,
    val curve: FarmCurve?,
    val crops: List<FarmCropState>,
    val work: List<FarmWork>,
    val notify: FarmNotice?,
)

private fun <T> JSONArray.list(f: (JSONObject) -> T): List<T> = List(length()) { f(getJSONObject(it)) }
private fun JSONObject.strOrNull(k: String): String? = if (isNull(k) || !has(k)) null else optString(k)

object FarmRepository {
    private const val API = PlacesRepository.API

    suspend fun catalog(): Fetched<FarmCatalog> = Http.get("$API/farm-catalog", "farm_catalog").map { body ->
        val d = JSONObject(body).getJSONObject("data")
        FarmCatalog(
            topography = d.getJSONArray("topography").list { FarmOption(it.getString("id"), it.getString("label"), it.optString("hint")) },
            systems = d.getJSONArray("systems").list { FarmSystem(it.getString("id"), it.getString("label"), it.getString("short")) },
            categories = d.getJSONArray("categories").list { it.getString("id") to it.getString("label") },
            crops = d.getJSONArray("crops").list { o ->
                val s = o.getJSONArray("systems")
                FarmCropDef(o.getString("id"), o.getString("name"), o.getString("category"), o.getDouble("limit"), List(s.length()) { s.getString(it) })
            },
        )
    }

    /** «الزراعة»'s watering and spraying at a place with no farm set up (the past week's rain and the soil too). */
    suspend fun fieldwork(lat: Double, lon: Double): Fetched<List<FarmWork>> {
        val la = "%.2f".format(java.util.Locale.US, lat)
        val lo = "%.2f".format(java.util.Locale.US, lon)
        return Http.get("$API/fieldwork?lat=$la&lon=$lo", "fieldwork_${la}_$lo").map { body ->
            JSONObject(body).getJSONObject("data").getJSONArray("work")
                .list { FarmWork(it.getString("key"), it.getString("title"), it.getString("status"), it.getString("pill"), it.getString("headline"), it.getString("when")) }
                .filter { it.key == "water" || it.key == "spray" }
        }
    }

    suspend fun report(farm: Farm): Fetched<FarmReport> = Http.get("$API/farm?${farm.query()}", "farm_${farm.query().hashCode()}").map { body ->
        val d = JSONObject(body).getJSONObject("data")
        FarmReport(
            checkedAt = d.optString("checkedAt"),
            hazards = d.getJSONArray("hazards").list { FarmHazard(it.getString("type"), it.getString("level"), it.getString("title"), it.getString("text")) },
            curve = d.optJSONObject("curve")?.let { c ->
                FarmCurve(c.getString("crop"), c.getDouble("limit"), c.getJSONArray("points").list { it.getString("t") to it.getDouble("c") })
            },
            crops = d.getJSONArray("crops").list { o ->
                val st = o.optJSONArray("steps")
                FarmCropState(
                    o.getString("name"), o.getString("systemLabel"), o.getString("state"),
                    if (st == null) emptyList() else List(st.length()) { st.getString(it) }, o.strOrNull("note"),
                )
            },
            work = d.getJSONArray("work").list { FarmWork(it.getString("key"), it.getString("title"), it.getString("status"), it.getString("pill"), it.getString("headline"), it.getString("when")) },
            notify = d.optJSONObject("notify")?.let { FarmNotice(it.getString("key"), it.getString("type"), it.getString("title"), it.getString("body")) },
        )
    }
}

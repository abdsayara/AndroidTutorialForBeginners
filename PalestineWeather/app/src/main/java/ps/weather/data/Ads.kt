package ps.weather.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

// Local ads, the same ones the website shows: one place on each page (two on the home page),
// never above the weather card, inside warnings or on the alerts and satellite pages, and none on
// the home page while a serious warning is out. Google's ads in an app need AdMob, not AdSense.

data class Ad(
    val id: String,
    val advertiser: String?,
    val title: String?,
    val body: String?,
    val cta: String,
    val url: String?,
    val phone: String?,
    val image: String?,
    val emoji: String?,
    val color: String?,
    val kind: String,
    val slots: List<String>,
    val cities: List<String>,
    val categories: List<String>,
    val weight: Int,
) {
    /** A picture with no words: the picture is the whole ad. */
    val pictureOnly: Boolean get() = image != null && title == null && body == null
    /** The name to read out for the ad. */
    val name: String get() = advertiser ?: title ?: ""
    /** Where a tap goes (optional): the advertiser's page, else a call. */
    val target: String? get() = url ?: phone?.let { "tel:$it" }
}

data class AdFeed(val ads: List<Ad>, val quiet: Boolean)

object AdsRepository {
    private const val API = PlacesRepository.API
    private var feed: AdFeed? = null
    private var at = 0L
    private val seen = mutableSetOf<String>()

    /** The chosen place, for ads meant for some towns only. */
    @Volatile var place: City? = null

    private fun JSONArray?.strings(): List<String> = if (this == null) emptyList() else List(length()) { optString(it) }.filter { it.isNotBlank() }
    private fun JSONObject.str(k: String): String? = if (isNull(k)) null else optString(k).takeIf { it.isNotBlank() }

    fun parse(body: String): AdFeed {
        val d = JSONObject(body).getJSONObject("data")
        val arr = d.optJSONArray("ads") ?: JSONArray()
        val ads = List(arr.length()) { i ->
            val o = arr.getJSONObject(i)
            Ad(
                o.getString("id"), o.str("advertiser"), o.str("title"), o.str("body"), o.str("cta") ?: "المزيد",
                o.str("url")?.takeIf { it.startsWith("https://") || it.startsWith("http://") },
                o.str("phone")?.takeIf { Regex("^\\+?\\d{6,20}$").matches(it) },
                o.str("image")?.takeIf { it.startsWith("https://") }, o.str("emoji"), o.str("color"), o.optString("kind"),
                o.optJSONArray("slots").strings(), o.optJSONArray("cities").strings(), o.optJSONArray("categories").strings(),
                o.optInt("weight", 1).coerceIn(1, 100),
            )
        }.filter { it.title != null || it.body != null || it.image != null } // words or a picture, or no ad
        return AdFeed(ads, d.optBoolean("quiet"))
    }

    /** Today's ads, asked for at most every ten minutes; none when they cannot be fetched. */
    suspend fun load(): AdFeed {
        feed?.let { if (System.currentTimeMillis() - at < 10 * 60_000) return it }
        val f = runCatching { parse(Http.get("$API/ads", "ads").value) }.getOrElse { feed ?: AdFeed(emptyList(), false) }
        feed = f
        at = System.currentTimeMillis()
        return f
    }

    private fun norm(s: String?) = (s ?: "").replace(Regex("[ً-ْـ]"), "")
        .replace(Regex("[أإآ]"), "ا").replace('ة', 'ه').replace('ى', 'ي').removePrefix("قرب ").trim()

    fun forPlace(ad: Ad, place: City?): Boolean {
        if (ad.cities.isEmpty()) return true
        val here = listOfNotNull(place?.name, place?.area).map(::norm).filter { it.isNotEmpty() }
        return ad.cities.map(::norm).any { c -> here.any { it.contains(c) || c.contains(it) } }
    }

    /** One ad for a place on a page, chosen by weight among those that fit. */
    fun pick(ads: List<Ad>, slot: String, place: City?, category: String? = null, rnd: Double = Math.random()): Ad? {
        val fit = ads.filter { a ->
            slot in a.slots && forPlace(a, place) && (category == null || a.categories.isEmpty() || category in a.categories)
        }
        if (fit.isEmpty()) return null
        var r = rnd * fit.sumOf { it.weight }
        for (a in fit) { r -= a.weight; if (r < 0) return a }
        return fit.last()
    }

    /** Counts a view (once per ad while the app is open) or a tap, for the advertiser's report. */
    suspend fun count(ad: Ad, click: Boolean) {
        if (!click && !seen.add(ad.id)) return
        withContext(Dispatchers.IO) {
            runCatching {
                val q = (if (click) "click=1&" else "") + "ids=" + URLEncoder.encode(ad.id, "UTF-8")
                val conn = URL("$API/ad-seen?$q").openConnection() as HttpURLConnection
                conn.connectTimeout = 5_000
                conn.readTimeout = 5_000
                try { conn.responseCode } finally { conn.disconnect() }
            }
        }
    }
}

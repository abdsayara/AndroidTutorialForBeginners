package ps.weather.data

import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder

/** «دليل فلسطين»: businesses, ministries and services, served from our own database by the web API. */
object DirectoryRepository {
    data class Category(val id: String, val name: String, val emoji: String)

    val CATEGORIES = listOf(
        Category("food", "مطاعم ومقاهٍ", "🍽️"),
        Category("shops", "محلات", "🛍️"),
        Category("pharmacy", "صيدليات", "💊"),
        Category("health", "مستشفيات وعيادات", "🏥"),
        Category("banks", "بنوك وصرافون", "🏦"),
        Category("gov", "وزارات وجهات حكومية", "🏛️"),
        Category("companies", "شركات ومكاتب", "🏢"),
        Category("education", "جامعات ومدارس", "🎓"),
        Category("hotels", "فنادق", "🏨"),
        Category("fuel", "محطات وقود", "⛽"),
        Category("embassies", "سفارات وممثليات", "🏳️"),
    )

    val CITIES = listOf(
        "ramallah" to "رام الله والبيرة",
        "nablus" to "نابلس",
        "hebron" to "الخليل",
        "bethlehem" to "بيت لحم",
        "tulkarm" to "طولكرم",
        "jenin" to "جنين",
        "jerusalem" to "القدس",
        "qalqilya" to "قلقيلية",
        "salfit" to "سلفيت",
        "jericho" to "أريحا",
        "tubas" to "طوباس",
        "northgaza" to "شمال غزة",
        "gaza" to "غزة",
        "deirbalah" to "دير البلح",
        "khanyounis" to "خان يونس",
        "rafah" to "رفح",
    )

    fun cityName(id: String?) = CITIES.firstOrNull { it.first == id }?.second
    fun category(id: String?) = CATEGORIES.firstOrNull { it.id == id }

    data class Item(
        val id: Long, val name: String, val category: String, val kind: String?, val city: String?,
        val address: String?, val phone: String?, val open: Boolean?, val km: Double?, val locality: String? = null,
    )

    data class Page(val total: Int, val items: List<Item>)

    data class HoursRow(val days: String, val text: String, val weekdays: List<Int>)
    data class Source(val name: String, val url: String)

    data class Place(
        val id: Long, val name: String, val nameEn: String?, val category: String, val kind: String?,
        val city: String?, val lat: Double?, val lon: Double?, val address: String?,
        val phones: List<String>, val whatsapp: String?, val website: String?, val facebook: String?,
        val email: String?, val cuisine: String?, val hours: List<HoursRow>, val hoursText: String?,
        val open: Boolean?, val today: Int, val verified: Boolean, val sources: List<Source>,
        val locality: String? = null,
    )

    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8")
    private fun JSONObject.str(k: String): String? = if (!has(k) || isNull(k)) null else optString(k).takeIf { it.isNotBlank() }
    private fun JSONObject.dbl(k: String): Double? = if (!has(k) || isNull(k)) null else optDouble(k).takeIf { !it.isNaN() }
    private fun JSONObject.bool(k: String): Boolean? = if (!has(k) || isNull(k)) null else optBoolean(k)
    private fun <T> JSONArray?.list(f: (Int) -> T): List<T> = if (this == null) emptyList() else List(length(), f)

    suspend fun search(
        cat: String?, city: String?, q: String, lat: Double?, lon: Double?, openNow: Boolean, offset: Int,
    ): Fetched<Page> {
        val params = buildList {
            cat?.let { add("cat=$it") }
            city?.let { add("city=$it") }
            q.trim().takeIf { it.isNotEmpty() }?.let { add("q=" + enc(it.take(60))) }
            if (lat != null && lon != null) add(String.format(java.util.Locale.US, "lat=%.4f&lon=%.4f", lat, lon))
            if (openNow) add("open=1")
            if (offset > 0) add("offset=$offset")
        }.joinToString("&")
        // Only the plain category/city lists are worth keeping for offline use.
        val key = if (q.isBlank() && lat == null && !openNow && offset == 0) "dir_${cat}_$city" else "dir_query_${params.hashCode()}"
        return Http.get("${PlacesRepository.API}/directory?$params", key).map { body ->
            val d = JSONObject(body).getJSONObject("data")
            val arr = d.optJSONArray("items")
            Page(d.optInt("total"), arr.list { i ->
                arr!!.getJSONObject(i).let {
                    Item(
                        it.optLong("id"), it.optString("name"), it.optString("category"), it.str("kind"), it.str("city"),
                        it.str("address"), it.str("phone"), it.bool("open"), it.dbl("km"), it.str("locality"),
                    )
                }
            })
        }
    }

    suspend fun place(id: Long): Fetched<Place> =
        Http.get("${PlacesRepository.API}/place?id=$id", "place_$id").map { body ->
            val p = JSONObject(body).getJSONObject("data")
            val phones = p.optJSONArray("phones")
            val hours = p.optJSONArray("hours")
            val sources = p.optJSONArray("sources")
            Place(
                p.optLong("id"), p.optString("name"), p.str("nameEn"), p.optString("category"), p.str("kind"),
                p.str("city"), p.dbl("lat"), p.dbl("lon"), p.str("address"),
                phones.list { phones!!.optString(it) }.filter { it.isNotBlank() },
                p.str("whatsapp"), p.str("website"), p.str("facebook"), p.str("email"), p.str("cuisine"),
                hours.list { i ->
                    hours!!.getJSONObject(i).let { h ->
                        val w = h.optJSONArray("weekdays")
                        HoursRow(h.optString("days"), h.optString("text"), w.list { w!!.optInt(it) })
                    }
                },
                p.str("hoursText"), p.bool("open"), p.optInt("today", -1), p.optBoolean("verified"),
                sources.list { i -> sources!!.getJSONObject(i).let { Source(it.optString("name"), it.optString("url")) } }
                    .filter { it.url.startsWith("https://") || it.url.startsWith("http://") },
                p.str("locality"),
            )
        }

    /** 022961199 → 02-2961199; 0599123456 → 059-912-3456. */
    fun phoneText(p: String): String {
        val d = p.filter { it.isDigit() || it == '+' }
        return when {
            d.length == 10 && d.startsWith("05") -> "${d.take(3)}-${d.substring(3, 6)}-${d.substring(6)}"
            d.length == 9 && d.startsWith("0") -> "${d.take(2)}-${d.substring(2)}"
            else -> d
        }
    }

    /** WhatsApp number in international form for a local mobile (059/056 are Palestinian, the rest Israeli). */
    fun whatsappNumber(p: String): String? {
        val d = p.filter { it.isDigit() }
        return when {
            d.length == 10 && (d.startsWith("059") || d.startsWith("056")) -> "970" + d.drop(1)
            d.length == 10 && d.startsWith("05") -> "972" + d.drop(1)
            d.length >= 11 && (d.startsWith("970") || d.startsWith("972")) -> d
            else -> null
        }
    }
}

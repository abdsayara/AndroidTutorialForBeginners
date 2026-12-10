package ps.weather.data

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject

/** [topic] is the Firebase topic a phone follows while that alert's switch is on. */
enum class AlertType(val label: String, val topic: String? = null) {
    RAIN("مطر", "rain"),
    FROST("صقيع", "frost"),
    HEAT("حر", "heat"),
    WIND("رياح وغبار", "wind"),
    QUAKE("زلازل", "quake"),
    /** Sent by hand from the Firebase console only. */
    EARLY("إنذار مبكر", "early_warning"),
    GENERAL("عام", "general"),
    /** The 7:00 summary; it has its own switch, so it is not among the alert switches. */
    MORNING("الملخص الصباحي"),
}

enum class AlertLevel(val label: String) { INFO("للعلم"), WARN("تحذير"), HIGH("خطر") }

data class AlertRecord(
    val key: String,
    val type: AlertType,
    val level: AlertLevel,
    val title: String,
    val body: String,
    val cityName: String,
    val time: Long,
)

/** User settings and the alert history, kept in SharedPreferences. */
class Prefs(context: Context) {
    private val sp: SharedPreferences = context.getSharedPreferences("pw", Context.MODE_PRIVATE)

    init { Units.load(sp); ps.weather.i18n.I18n.load(context) }

    /** Sets one unit («temp», «rain» or «wind») and applies it at once. */
    fun setUnit(kind: String, v: String) {
        sp.edit().putString("unit_$kind", v).apply()
        when (kind) { "temp" -> Units.temp = v; "rain" -> Units.rain = v; "wind" -> Units.wind = v }
    }

    var cityId: String
        get() = sp.getString("city", CITIES.first().id)!!
        set(v) = sp.edit().putString("city", v).apply()

    /** The selected place: a chosen village / GPS point if any, else the selected listed city. */
    fun selectedPlace(): City = runCatching {
        sp.getString("place", null)?.let { s ->
            val o = JSONObject(s)
            City(
                id = o.getString("id"), name = o.getString("name"),
                lat = o.getDouble("lat"), lon = o.getDouble("lon"),
                region = Region.valueOf(o.getString("region")), major = false,
                kind = PlaceKind.valueOf(o.getString("kind")),
                area = o.optString("area").takeIf { !o.isNull("area") },
                accuracyM = if (o.has("acc")) o.getInt("acc") else null,
                elevation = if (o.has("elev")) o.getDouble("elev") else null,
                confirmed = o.optBoolean("conf", false),
            )
        }
    }.getOrNull()?.let(::repairPlace) ?: cityById(cityId)

    /**
     * A saved position that an earlier version moved from a precise reading to the listed point of
     * the place chosen instead: back to where the device really was.
     */
    private fun repairPlace(p: City): City {
        if (p.kind != PlaceKind.GPS || !p.confirmed || (p.accuracyM ?: Int.MAX_VALUE) > Locator.ROUGH_M) return p
        val f = placeFixes().firstOrNull {
            it.getString("name") == p.name && kotlin.math.abs(it.getDouble("plat") - p.lat) < 1e-4 && kotlin.math.abs(it.getDouble("plon") - p.lon) < 1e-4
        } ?: return p
        if (kotlin.math.abs(f.getDouble("lat") - p.lat) < 1e-4 && kotlin.math.abs(f.getDouble("lon") - p.lon) < 1e-4) return p
        return p.copy(lat = f.getDouble("lat"), lon = f.getDouble("lon"), elevation = null).also { select(it) }
    }

    fun select(place: City) {
        if (place.isListed) {
            sp.edit().putString("city", place.id).remove("place").apply()
        } else {
            val o = JSONObject()
                .put("id", place.id).put("name", place.name).put("lat", place.lat).put("lon", place.lon)
                .put("region", place.region.name).put("kind", place.kind.name).put("area", place.area ?: JSONObject.NULL)
            place.accuracyM?.let { o.put("acc", it) }
            place.elevation?.let { o.put("elev", it) }
            if (place.confirmed) o.put("conf", true)
            sp.edit().putString("place", o.toString()).apply()
        }
    }

    /**
     * Places corrected after a location: where the device said the person was, and the place they
     * chose instead (newest first). A later location within 1.5 km of one takes that place's name.
     */
    private fun placeFixes(): List<JSONObject> = runCatching {
        val a = org.json.JSONArray(sp.getString("place_fixes", "[]"))
        List(a.length()) { a.getJSONObject(it) }
    }.getOrDefault(emptyList())

    private fun km(lat1: Double, lon1: Double, lat2: Double, lon2: Double) =
        Math.hypot((lat1 - lat2) * 111.2, (lon1 - lon2) * 111.2 * Math.cos(Math.toRadians(lat1)))

    /** A place the person corrected here before stands in for what the device named. */
    fun applyFix(p: City): City {
        val f = placeFixes().firstOrNull { km(it.getDouble("lat"), it.getDouble("lon"), p.lat, p.lon) <= 1.5 } ?: return p
        val plat = f.getDouble("plat"); val plon = f.getDouble("plon")
        // A precise reading is where the person really is: only the name changes, never the point the
        // weather and height are for (a place's listed point can be wrong). A rough reading near the
        // place they chose takes the place's point instead.
        val precise = p.accuracyM != null && p.accuracyM <= Locator.ROUGH_M
        val keep = precise || km(p.lat, p.lon, plat, plon) <= 3
        return p.copy(
            lat = if (keep) p.lat else plat, lon = if (keep) p.lon else plon,
            name = f.getString("name"), area = f.optString("area").takeIf { !f.isNull("area") && it.isNotBlank() },
            confirmed = true,
        )
    }

    /** Remembers that at the device's position `from` the person is really in `to`; the corrected place. */
    fun saveFix(from: City, to: City): City {
        val fix = JSONObject().put("lat", from.lat).put("lon", from.lon).put("name", to.name)
            .put("area", to.area ?: JSONObject.NULL).put("plat", to.lat).put("plon", to.lon)
        val kept = placeFixes().filter { km(it.getDouble("lat"), it.getDouble("lon"), from.lat, from.lon) > 0.5 }
        val all = org.json.JSONArray().put(fix).also { a -> kept.take(19).forEach { a.put(it) } }
        sp.edit().putString("place_fixes", all.toString()).apply()
        return applyFix(from)
    }

    var favorites: Set<String>
        get() = sp.getStringSet("favorites", setOf("jerusalem", "gaza"))!!
        set(v) = sp.edit().putStringSet("favorites", v).apply()


    /** «مزرعتي»: the farmer's land and crops, on this phone only; null until set up. */
    var farm: Farm?
        get() = sp.getString("farm", null)?.let { Farm.fromJson(it) }
        set(v) = sp.edit().apply { if (v == null) remove("farm") else putString("farm", v.toJson()) }.apply()

    /** «الطاقة الشمسية»: the home's panels, on this phone only; null until set up. */
    var solar: SolarSystem?
        get() = sp.getString("solar", null)?.let { SolarSystem.fromJson(it) }
        set(v) = sp.edit().apply { if (v == null) remove("solar") else putString("solar", v.toJson()) }.apply()

    /** «بئري»: the home's rainwater well, on this phone only; null until set up. */
    var well: Well?
        get() = sp.getString("well", null)?.let { Well.fromJson(it) }
        set(v) = sp.edit().apply { if (v == null) remove("well") else putString("well", v.toJson()) }.apply()

    /** «البحر»: the beach last chosen (null: the one nearest the chosen place), and its two alerts. */
    var seaSpot: String?
        get() = sp.getString("sea_spot", null)
        set(v) = sp.edit().putString("sea_spot", v).apply()
    var seaRoughAlert: Boolean
        get() = sp.getBoolean("sea_rough", false)
        set(v) = sp.edit().putBoolean("sea_rough", v).apply()
    var seaCalmAlert: Boolean
        get() = sp.getBoolean("sea_calm", false)
        set(v) = sp.edit().putBoolean("sea_calm", v).apply()

    /** The «More» tiles whose «جديد» badge was seen: opened once, the badge goes. */
    fun isNew(id: String) = id !in (sp.getStringSet("seen_new", emptySet()) ?: emptySet())
    fun markSeen(id: String) { if (isNew(id)) sp.edit().putStringSet("seen_new", (sp.getStringSet("seen_new", emptySet()) ?: emptySet()) + id).apply() }
    /** The day each sea alert was last sent for. */
    var lastSeaRough: String
        get() = sp.getString("last_sea_rough", "")!!
        set(v) = sp.edit().putString("last_sea_rough", v).apply()
    var lastSeaCalm: String
        get() = sp.getString("last_sea_calm", "")!!
        set(v) = sp.edit().putString("last_sea_calm", v).apply()

    /** The 7:00 morning notification. */
    var morningEnabled: Boolean
        get() = sp.getBoolean("morning", true)
        set(v) = sp.edit().putBoolean("morning", v).apply()
    var lastMorningDate: String
        get() = sp.getString("morning_last", "")!!
        set(v) = sp.edit().putString("morning_last", v).apply()

    /** "Rain is coming" from the 15-minute nowcast. */
    var rainSoonEnabled: Boolean
        get() = sp.getBoolean("rain_soon", true)
        set(v) = sp.edit().putBoolean("rain_soon", v).apply()
    var lastRainSoonAt: Long
        get() = sp.getLong("rain_soon_last", 0L)
        set(v) = sp.edit().putLong("rain_soon_last", v).apply()

    /** A notification a quarter of an hour before each chosen prayer: off until the person turns it on. */
    var prayerEnabled: Boolean
        get() = sp.getBoolean("prayer_notify", false)
        set(v) = sp.edit().putBoolean("prayer_notify", v).apply()
    var prayerChosen: Set<String>
        get() = sp.getStringSet("prayer_chosen", null) ?: setOf("الفجر", "الظهر", "العصر", "المغرب", "العشاء")
        set(v) = sp.edit().putStringSet("prayer_chosen", v).apply()

    /** The dollar and the dinar in shekels every morning at 9: off until the person turns it on. */
    var currencyEnabled: Boolean
        get() = sp.getBoolean("currency_notify", false)
        set(v) = sp.edit().putBoolean("currency_notify", v).apply()
    var lastCurrencyDate: String
        get() = sp.getString("currency_last", "")!!
        set(v) = sp.edit().putString("currency_last", v).apply()

    /** Home sections in the order the person chose, and the ones they hid. */
    var homeOrder: List<String>
        get() = sp.getString("home_order", "")!!.split(',').filter { it.isNotBlank() }
        set(v) = sp.edit().putString("home_order", v.joinToString(",")).apply()
    var homeHidden: Set<String>
        get() = sp.getStringSet("home_hidden", emptySet())!!.toSet()
        set(v) = sp.edit().putStringSet("home_hidden", v.toSet()).apply()

    fun alertEnabled(type: AlertType): Boolean = sp.getBoolean("alert_${type.name}", type != AlertType.HEAT)
    fun setAlertEnabled(type: AlertType, on: Boolean) = sp.edit().putBoolean("alert_${type.name}", on).apply()

    // ---------------------------------------------------------- alert history

    fun alerts(): List<AlertRecord> {
        val arr = JSONArray(sp.getString("alerts", "[]"))
        return List(arr.length()) { i ->
            val o = arr.getJSONObject(i)
            AlertRecord(
                key = o.getString("key"),
                type = AlertType.valueOf(o.getString("type")),
                level = AlertLevel.valueOf(o.getString("level")),
                title = o.getString("title"),
                body = o.getString("body"),
                cityName = o.optString("city"),
                time = o.getLong("time"),
            )
        }
    }

    /** Adds the alert unless one with the same key exists. Returns true when it is new. */
    fun addAlert(a: AlertRecord): Boolean {
        val current = alerts()
        if (current.any { it.key == a.key }) return false
        val cutoff = System.currentTimeMillis() - 30L * 24 * 3600 * 1000
        val kept = (listOf(a) + current).filter { it.time >= cutoff }.take(200)
        val arr = JSONArray()
        kept.forEach {
            arr.put(
                JSONObject()
                    .put("key", it.key).put("type", it.type.name).put("level", it.level.name)
                    .put("title", it.title).put("body", it.body).put("city", it.cityName).put("time", it.time)
            )
        }
        sp.edit().putString("alerts", arr.toString()).apply()
        return true
    }

    /** Takes an alert out of the history (one the owner withdrew). Returns true when it was there. */
    fun removeAlert(key: String): Boolean {
        val arr = JSONArray(sp.getString("alerts", "[]"))
        val kept = JSONArray()
        for (i in 0 until arr.length()) arr.getJSONObject(i).let { if (it.optString("key") != key) kept.put(it) }
        if (kept.length() == arr.length()) return false
        sp.edit().putString("alerts", kept.toString()).apply()
        return true
    }

    /** The early warning the person closed on the home page: it is not shown again. */
    var closedWarning: String?
        get() = sp.getString("closed_warning", null)
        set(v) = sp.edit().putString("closed_warning", v).apply()

    /** When the person last opened «التنبيهات السابقة»: newer alerts light the bell's dot. */
    var alertsSeenAt: Long
        get() = sp.getLong("alerts_seen", 0L)
        set(v) = sp.edit().putLong("alerts_seen", v).apply()
    fun hasUnseenAlerts(): Boolean = alerts().any { it.time > alertsSeenAt }

    /** When the alert check last ran (shown on the alerts screen, so the watch is visible). */
    var lastAlertCheck: Long
        get() = sp.getLong("alerts_checked", 0L)
        set(v) = sp.edit().putLong("alerts_checked", v).apply()

    /** «أنشطتي»: the activity last chosen on the home page. */
    var activity: String
        get() = sp.getString("activity", "car")!!
        set(v) = sp.edit().putString("activity", v).apply()

    /** «صحتي»: the health index last chosen, and whether that tab is open. */
    var healthKind: String
        get() = sp.getString("health_kind", "asthma")!!
        set(v) = sp.edit().putString("health_kind", v).apply()
    var lifeHealth: Boolean
        get() = sp.getBoolean("life_health", false)
        set(v) = sp.edit().putBoolean("life_health", v).apply()

    /** The coming days as columns with a curve (true, the default for everyone since Dec 2026) or as a list. */
    var weekColumns: Boolean
        get() = sp.getBoolean("week_columns2", true)
        set(v) = sp.edit().putBoolean("week_columns2", v).apply()

    /** «الوضع الفاتح»: a plain light page instead of glass over the sky. */
    var lightTheme: Boolean
        get() = sp.getBoolean("light_theme", false)
        set(v) = sp.edit().putBoolean("light_theme", v).apply()

    /** The first-launch welcome has been seen. */
    var welcomed: Boolean
        get() = sp.getBoolean("welcomed", false)
        set(v) = sp.edit().putBoolean("welcomed", v).apply()
    /** The last sky seen, so the intro opens on it. */
    var lastSky: String
        get() = sp.getString("last_sky", "DAY")!!
        set(v) = sp.edit().putString("last_sky", v).apply()

    fun clearAlerts() = sp.edit().putString("alerts", "[]").apply()
}

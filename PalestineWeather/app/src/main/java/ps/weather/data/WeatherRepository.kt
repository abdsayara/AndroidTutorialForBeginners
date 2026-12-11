package ps.weather.data

import kotlinx.coroutines.async
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.temporal.ChronoUnit

data class CurrentWeather(
    val temp: Double,
    val apparent: Double,
    val humidity: Int,
    val windSpeed: Double,
    val windDirection: Int,
    val code: Int,
    val isDay: Boolean,
    /** The UV index right now: nothing at night; null when the source does not say. */
    val uv: Double? = null,
)

data class HourPoint(
    val time: LocalDateTime,
    val temp: Double,
    val precipProb: Int,
    val precip: Double,
    val code: Int,
    val wind: Double,
    val isDay: Boolean,
    /** Relative humidity (%), when given. */
    val humidity: Double? = null,
    /** The temperature as it feels, the UV index, visibility (m) and sea-level pressure (hPa), when given. */
    val feels: Double? = null,
    val uv: Double? = null,
    val visibility: Double? = null,
    val pressure: Double? = null,
)

data class DayPoint(
    val date: LocalDate,
    val code: Int,
    val max: Double,
    val min: Double,
    val precipProbMax: Int,
    val precipSum: Double,
    val windMax: Double,
    val uvMax: Double,
    val sunrise: LocalDateTime?,
    val sunset: LocalDateTime?,
)

/** Dust and PM10 (µg/m³) for an hour. */
data class AirHour(val time: LocalDateTime, val dust: Double?, val pm10: Double?)

data class AirInfo(
    val aqi: Int?, val dust: Double?, val dustMax: Double?, val dustMaxAt: LocalDateTime?, val time: LocalDateTime?,
    /** Today and tomorrow hour by hour, for «أنشطتي» and «صحتي». */
    val hourly: List<AirHour> = emptyList(),
)

/** Rain in one 15-minute step (mm). */
data class MinutePoint(val time: LocalDateTime, val precip: Double)

data class Forecast(
    val current: CurrentWeather,
    val hours: List<HourPoint>,
    val days: List<DayPoint>,
    /** Metres above sea level (negative below it), from Open-Meteo's 90 m terrain model. */
    val elevation: Double? = null,
    /** The next 3 hours in 15-minute steps, for the rain nowcast. */
    val minutely: List<MinutePoint> = emptyList(),
    /** Yesterday's high, to say whether today is warmer or colder. */
    val yesterdayMax: Double? = null,
    /** The time of the current reading (local). */
    val currentTime: LocalDateTime? = null,
    /** Rain over the next day by the majority of three models; null when the other models could not be reached. */
    val rainOutlook: RainOutlook? = null,
    /** The IMS models' 6-hour rain windows here (for «أنشطتي»). */
    val imsWindows: List<ImsWindow> = emptyList(),
) {
    /** Index of the current hour in [hours]. */
    val nowIndex: Int
        get() {
            val now = LocalDateTime.now().truncatedTo(ChronoUnit.HOURS)
            return hours.indexOfFirst { !it.time.isBefore(now) }.coerceAtLeast(0)
        }
}

data class CityNow(val temp: Double, val wind: Double, val code: Int, val precipProb: Int, val elevation: Double? = null)

/** Hourly values on a regular lat/lon grid over Palestine, for the map's rain, cloud and storm layers. */
data class GridData(
    val lats: DoubleArray,
    val lons: DoubleArray,
    val times: List<LocalDateTime>,
    /** [point][hour] */
    val precip: List<DoubleArray>,
    val cloud: List<DoubleArray>,
    val cape: List<DoubleArray>,
    val nowIndex: Int,
    /** Wind speed (km/h) and the direction it comes from (degrees), [point][hour]. */
    val wind: List<DoubleArray> = emptyList(),
    val windDir: List<DoubleArray> = emptyList(),
)

/** Weather from Open-Meteo (https://open-meteo.com) — free, no API key. */
object WeatherRepository {
    private const val FORECAST = "https://api.open-meteo.com/v1/forecast"
    private const val AIR = "https://air-quality-api.open-meteo.com/v1/air-quality"

    suspend fun forecast(lat: Double, lon: Double): Fetched<Forecast> {
        val url = "$FORECAST?latitude=$lat&longitude=$lon" +
            "&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m,wind_direction_10m,uv_index" +
            "&hourly=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,wind_speed_10m,is_day,uv_index,visibility,pressure_msl" +
            "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max,uv_index_max,sunrise,sunset" +
            // Rain every 15 minutes for the next 3 hours (the nowcast), and yesterday for comparison.
            "&minutely_15=precipitation&forecast_minutely_15=12&past_minutely_15=0&past_days=1" +
            "&timezone=auto&forecast_days=14"
        // The forecast and its three companions are fetched side by side; the companions get a short
        // time limit, so a slow one never holds the forecast back (it stands on its own without them).
        return kotlinx.coroutines.coroutineScope {
            val extra = 3_500L
            val modelsJob = async { kotlinx.coroutines.withTimeoutOrNull(extra) { runCatching { parseRainModels(Http.get(rainModelsUrl(lat, lon), "rainmodels_${lat}_$lon").value) }.getOrNull() } }
            // Rain "now" is the radar's: this hour is corrected by it.
            val radarJob = async { kotlinx.coroutines.withTimeoutOrNull(extra) { RainWatchRepository.watch(lat, lon) } }
            // The coming days are weighed with the IMS models' rain maps too, not Open-Meteo's alone.
            val imsJob = async { kotlinx.coroutines.withTimeoutOrNull(extra) { runCatching { ImsRainRepository.fetch(lat, lon) }.getOrNull() } }
            // ECMWF, GFS and ICON together for the next three days, hour by hour.
            val hourlyJob = async { kotlinx.coroutines.withTimeoutOrNull(extra) { runCatching { HourlyModelsRepository.fetch(lat, lon) }.getOrNull() } }
            val fc = Http.get(url, "forecast6_${lat}_$lon").map { parseForecast(JSONObject(it)) }
            val models = modelsJob.await()
            val radar = radarJob.await()
            val ims = imsJob.await()
            val hourly = hourlyJob.await()
            fc.map { f0 ->
                val f = if (hourly == null) f0 else overlayModelHours(f0, hourly, f0.currentTime ?: LocalDateTime.now())
                val majority = if (models == null) f else applyRainMajority(f, rainOutlook(f.hours, models, f.currentTime ?: LocalDateTime.now()))
                blendImsHours(blendImsRain(radarCorrect(majority, radar), ims?.days.orEmpty()), ims?.windows.orEmpty()).copy(imsWindows = ims?.windows.orEmpty())
            }
        }
    }

    /** European AQI, or null when unavailable. */
    /** Air quality now, and dust (µg/m³) now and at its worst over the next 24 hours. */
    suspend fun air(lat: Double, lon: Double): AirInfo? = runCatching {
        val url = "$AIR?latitude=$lat&longitude=$lon&current=european_aqi,dust&hourly=dust,pm10&forecast_days=2&timezone=auto"
        val o = JSONObject(Http.get(url, "air3_${lat}_$lon").value)
        val c = o.getJSONObject("current")
        val now = runCatching { LocalDateTime.parse(c.optString("time")) }.getOrNull()
        val h = o.optJSONObject("hourly")
        val times = h?.getJSONArray("time")?.strings().orEmpty()
        val dust = h?.getJSONArray("dust")?.doubles() ?: DoubleArray(0)
        val hourNow = now?.withMinute(0)
        val next = times.indices
            .map { LocalDateTime.parse(times[it]) to dust.getOrNull(it) }
            .filter { (t, v) -> v != null && !v.isNaN() && (hourNow == null || !t.isBefore(hourNow)) }
            .take(24)
        val peak = next.maxByOrNull { it.second!! }
        AirInfo(
            aqi = c.optDouble("european_aqi", Double.NaN).takeIf { !it.isNaN() }?.toInt(),
            dust = c.optDouble("dust", Double.NaN).takeIf { !it.isNaN() },
            dustMax = peak?.second,
            dustMaxAt = peak?.first,
            time = now,
            hourly = h?.optJSONArray("pm10")?.doubles().let { pm ->
                times.indices.map { i -> AirHour(LocalDateTime.parse(times[i]), dust.getOrNull(i)?.takeIf { !it.isNaN() }, pm?.getOrNull(i)?.takeIf { !it.isNaN() }) }
            },
        )
    }.getOrNull()

    suspend fun airQuality(lat: Double, lon: Double): Int? = air(lat, lon)?.aqi

    suspend fun citiesNow(cities: List<City>): Fetched<Map<String, CityNow>> {
        val url = "$FORECAST?latitude=${cities.joinToString(",") { it.lat.toString() }}" +
            "&longitude=${cities.joinToString(",") { it.lon.toString() }}" +
            "&current=temperature_2m,wind_speed_10m,weather_code" +
            "&hourly=precipitation_probability,precipitation&forecast_hours=1&timezone=auto"
        // The other two models' rain this hour: where most of the three see rain, the city shows it.
        val others = runCatching { asArray(Http.get(url.substringBefore("&current=") + "&hourly=precipitation&models=${RAIN_MODELS.joinToString(",")}&forecast_hours=1&timezone=auto", "cities_rain").value) }.getOrNull()
        // Rain "now" on the map is the radar's too.
        val radar = runCatching { JSONObject(Http.get("${PlacesRepository.API}/nowcast-areas", "nowcast_areas").value).getJSONObject("data").getJSONObject("areas") }.getOrNull()
        return Http.get(url, "cities_now2").map { body ->
            val arr = asArray(body)
            cities.indices.associate { i ->
                val o = arr.getJSONObject(i)
                val c = o.getJSONObject("current")
                val h = o.getJSONObject("hourly")
                val m = others?.optJSONObject(i)?.optJSONObject("hourly")?.let { oh ->
                    majorityRain(listOf(h.optJSONArray("precipitation")?.optDouble(0, Double.NaN)) + RAIN_MODELS.map { oh.optJSONArray("precipitation_$it")?.optDouble(0, Double.NaN) })
                }
                val (prob0, code0) = correctHour(h.getJSONArray("precipitation_probability").optInt(0, 0), c.optInt("weather_code", 0), m)
                val r = radar?.optJSONObject(cities[i].id)
                val (code, prob) = radarCorrectNow(code0, prob0, r?.optString("state"), r?.optInt("level") ?: 0)
                cities[i].id to CityNow(
                    temp = c.optDouble("temperature_2m", 0.0),
                    wind = c.optDouble("wind_speed_10m", 0.0),
                    code = code,
                    precipProb = prob,
                    elevation = o.optDouble("elevation").takeIf { !it.isNaN() },
                )
            }
        }
    }

    suspend fun grid(): Fetched<GridData> {
        val lats = ArrayList<Double>()
        val lons = ArrayList<Double>()
        var lat = 29.5
        while (lat <= 33.25 + 1e-9) {
            var lon = 34.25
            while (lon <= 35.75 + 1e-9) {
                lats += lat; lons += lon
                lon += 0.25
            }
            lat += 0.25
        }
        val url = "$FORECAST?latitude=${lats.joinToString(",")}&longitude=${lons.joinToString(",")}" +
            // Six hours back and twelve ahead for the timeline; wind for the moving streaks.
            "&hourly=precipitation,cloud_cover,cape,wind_speed_10m,wind_direction_10m&past_hours=6&forecast_hours=13&timezone=auto"
        // The other two models' rain over the same points and hours: the rain layer is the middle of the three.
        val others = runCatching {
            asArray(Http.get("$FORECAST?latitude=${lats.joinToString(",")}&longitude=${lons.joinToString(",")}" +
                "&hourly=precipitation&models=${RAIN_MODELS.joinToString(",")}&past_hours=6&forecast_hours=13&timezone=auto", "grid_rain").value)
        }.getOrNull()
        return Http.get(url, "grid3").map { body ->
            val arr = asArray(body)
            var times = emptyList<LocalDateTime>()
            val precip = ArrayList<DoubleArray>()
            val cloud = ArrayList<DoubleArray>()
            val cape = ArrayList<DoubleArray>()
            val wind = ArrayList<DoubleArray>()
            val windDir = ArrayList<DoubleArray>()
            for (i in 0 until arr.length()) {
                val h = arr.getJSONObject(i).getJSONObject("hourly")
                if (i == 0) times = h.getJSONArray("time").strings().map(LocalDateTime::parse)
                val base = h.getJSONArray("precipitation").doubles()
                val oh = others?.optJSONObject(i)?.optJSONObject("hourly")
                precip += if (oh == null) base else DoubleArray(base.size) { k ->
                    majorityRain(listOf(base[k]) + RAIN_MODELS.map { oh.optJSONArray("precipitation_$it")?.optDouble(k, Double.NaN) })?.precip ?: Double.NaN
                }
                cloud += h.getJSONArray("cloud_cover").doubles()
                cape += h.getJSONArray("cape").doubles()
                wind += h.optJSONArray("wind_speed_10m")?.doubles() ?: DoubleArray(0)
                windDir += h.optJSONArray("wind_direction_10m")?.doubles() ?: DoubleArray(0)
            }
            val now = LocalDateTime.now().truncatedTo(ChronoUnit.HOURS)
            val nowIndex = times.indexOfFirst { !it.isBefore(now) }.let { if (it < 0) times.size - 1 else it }
            GridData(lats.toDoubleArray(), lons.toDoubleArray(), times, precip, cloud, cape, nowIndex, wind, windDir)
        }
    }

    private fun parseForecast(o: JSONObject): Forecast {
        val c = o.getJSONObject("current")
        val current = CurrentWeather(
            temp = c.optDouble("temperature_2m", 0.0),
            apparent = c.optDouble("apparent_temperature", 0.0),
            humidity = c.optInt("relative_humidity_2m", 0),
            windSpeed = c.optDouble("wind_speed_10m", 0.0),
            windDirection = c.optInt("wind_direction_10m", 0),
            code = c.optInt("weather_code", 0),
            isDay = c.optInt("is_day", 1) == 1,
            uv = if (c.optInt("is_day", 1) != 1) 0.0 else c.optDouble("uv_index").takeIf { !it.isNaN() },
        )

        val h = o.getJSONObject("hourly")
        val hTimes = h.getJSONArray("time").strings()
        val hTemp = h.getJSONArray("temperature_2m").doubles()
        val hProb = h.getJSONArray("precipitation_probability").doubles()
        val hPrecip = h.getJSONArray("precipitation").doubles()
        val hCode = h.getJSONArray("weather_code").doubles()
        val hWind = h.getJSONArray("wind_speed_10m").doubles()
        val hDay = h.getJSONArray("is_day").doubles()
        val hHum = h.optJSONArray("relative_humidity_2m")?.doubles()
        fun opt(name: String) = h.optJSONArray(name)?.doubles()
        val hFeels = opt("apparent_temperature")
        val hUv = opt("uv_index")
        val hVis = opt("visibility")
        val hPres = opt("pressure_msl")
        fun DoubleArray?.at(i: Int) = this?.getOrNull(i)?.takeIf { !it.isNaN() }
        val hours = hTimes.indices.map { i ->
            HourPoint(
                time = LocalDateTime.parse(hTimes[i]),
                temp = hTemp[i].orZero(),
                precipProb = hProb[i].orZero().toInt(),
                precip = hPrecip[i].orZero(),
                code = hCode[i].orZero().toInt(),
                wind = hWind[i].orZero(),
                isDay = hDay[i].orZero() > 0.5,
                humidity = hHum?.getOrNull(i)?.takeIf { !it.isNaN() },
                feels = hFeels.at(i), uv = hUv.at(i), visibility = hVis.at(i), pressure = hPres.at(i),
            )
        }

        val d = o.getJSONObject("daily")
        val dTimes = d.getJSONArray("time").strings()
        val dCode = d.getJSONArray("weather_code").doubles()
        val dMax = d.getJSONArray("temperature_2m_max").doubles()
        val dMin = d.getJSONArray("temperature_2m_min").doubles()
        val dProb = d.getJSONArray("precipitation_probability_max").doubles()
        val dSum = d.getJSONArray("precipitation_sum").doubles()
        val dWind = d.getJSONArray("wind_speed_10m_max").doubles()
        val dUv = d.getJSONArray("uv_index_max").doubles()
        val dRise = d.getJSONArray("sunrise").strings()
        val dSet = d.getJSONArray("sunset").strings()
        val days = dTimes.indices.map { i ->
            DayPoint(
                date = LocalDate.parse(dTimes[i]),
                code = dCode[i].orZero().toInt(),
                max = dMax[i].orZero(),
                min = dMin[i].orZero(),
                precipProbMax = dProb[i].orZero().toInt(),
                precipSum = dSum[i].orZero(),
                windMax = dWind[i].orZero(),
                uvMax = dUv[i].orZero(),
                sunrise = dRise.getOrNull(i)?.let { runCatching { LocalDateTime.parse(it) }.getOrNull() },
                sunset = dSet.getOrNull(i)?.let { runCatching { LocalDateTime.parse(it) }.getOrNull() },
            )
        }
        // past_days=1 adds yesterday: keep its high for the summary, not in the lists.
        val currentTime = runCatching { LocalDateTime.parse(c.optString("time")) }.getOrNull()
        val today = currentTime?.toLocalDate() ?: LocalDate.now()
        val m = o.optJSONObject("minutely_15")
        val minutely = if (m == null) emptyList() else {
            val mTimes = m.getJSONArray("time").strings()
            val mPrecip = m.getJSONArray("precipitation").doubles()
            mTimes.indices.map { i -> MinutePoint(LocalDateTime.parse(mTimes[i]), (mPrecip.getOrNull(i) ?: 0.0).orZero()) }
        }
        return Forecast(
            current,
            hours.filter { !it.time.toLocalDate().isBefore(today) },
            days.filter { !it.date.isBefore(today) },
            o.optDouble("elevation").takeIf { !it.isNaN() },
            minutely,
            days.lastOrNull { it.date.isBefore(today) }?.max,
            currentTime,
        )
    }

    /** Open-Meteo returns an object for one location and an array for several. */
    private fun asArray(body: String): JSONArray =
        if (body.trimStart().startsWith("[")) JSONArray(body) else JSONArray().put(JSONObject(body))
}

internal fun JSONArray.doubles(): DoubleArray = DoubleArray(length()) { optDouble(it, Double.NaN) }
internal fun JSONArray.strings(): List<String> = List(length()) { optString(it) }
internal fun Double.orZero(): Double = if (isNaN()) 0.0 else this

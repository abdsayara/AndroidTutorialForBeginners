package ps.weather.data

import android.content.SharedPreferences
import java.util.Locale
import kotlin.math.roundToInt

/**
 * «وحدات القياس»: the person's units. The data stay in °C, km/h and mm; only what is shown
 * changes. Read from the settings whenever a [Prefs] is made, so screens, workers and widgets agree.
 */
object Units {
    var temp = "c"   // c | f
    var rain = "mm"  // mm | in
    var wind = "kmh" // kmh | ms | mph | kn

    val WIND = linkedMapOf("kmh" to "كم/س", "ms" to "م/ث", "mph" to "ميل/س", "kn" to "عقدة")
    val RAIN = linkedMapOf("mm" to "ملم", "in" to "إنش")
    val TEMP = linkedMapOf("c" to "⁦°C⁩", "f" to "⁦°F⁩")

    fun load(sp: SharedPreferences) {
        temp = sp.getString("unit_temp", "c") ?: "c"
        rain = sp.getString("unit_rain", "mm") ?: "mm"
        wind = sp.getString("unit_wind", "kmh") ?: "kmh"
    }

    fun tempValue(c: Double) = if (temp == "f") c * 9 / 5 + 32 else c
    fun windValue(kmh: Double) = when (wind) { "ms" -> kmh / 3.6; "mph" -> kmh / 1.609344; "kn" -> kmh / 1.852; else -> kmh }
    fun windUnit() = WIND[wind] ?: "كم/س"
    /** «12 كم/س» in the chosen unit. */
    fun windText(kmh: Double) = "${windValue(kmh).roundToInt()} ${windUnit()}"
    /** «12 ملم» or «0.47 إنش». */
    fun rainText(mm: Double): String {
        if (rain == "in") { val v = mm / 25.4; return String.format(Locale.US, if (v < 1) "%.2f إنش" else "%.1f إنش", v) }
        return "${mm.roundToInt()} ملم"
    }
}

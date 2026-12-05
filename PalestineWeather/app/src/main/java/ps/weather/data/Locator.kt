package ps.weather.data

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Looper
import android.os.SystemClock
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Gets a fresh device position. GPS and the network are listened to together for a few seconds
 * and the most precise reading kept (the first is often a rough one from Wi-Fi or the cell
 * network); a position the phone saved earlier is used only when it is a couple of minutes old.
 */
object Locator {
    /** A reading less precise than this (metres) is shown as approximate. */
    const val ROUGH_M = 1500

    @SuppressLint("MissingPermission")
    suspend fun current(context: Context, timeoutMs: Long = 12_000): Location? {
        val lm = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        val providers = listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER)
            .filter { runCatching { lm.isProviderEnabled(it) }.getOrDefault(false) }
        val best = if (providers.isEmpty()) null else bestReading(lm, providers, timeoutMs)
        if (best != null) return best
        val now = SystemClock.elapsedRealtimeNanos()
        return listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER, LocationManager.PASSIVE_PROVIDER)
            .mapNotNull { runCatching { lm.getLastKnownLocation(it) }.getOrNull() }
            .filter { now - it.elapsedRealtimeNanos < 2 * 60 * 1_000_000_000L }
            .minByOrNull { it.accuracy }
    }

    /** Readings from every provider until one is within 30 m or the time is up: the most precise. */
    @SuppressLint("MissingPermission")
    @Suppress("DEPRECATION")
    private suspend fun bestReading(lm: LocationManager, providers: List<String>, timeoutMs: Long): Location? {
        var best: Location? = null
        val precise = CompletableDeferred<Unit>()
        val listener = object : LocationListener {
            override fun onLocationChanged(location: Location) {
                if (best == null || location.accuracy < best!!.accuracy) best = location
                if (location.accuracy <= 30f) precise.complete(Unit)
            }
            override fun onProviderDisabled(provider: String) {}
            override fun onProviderEnabled(provider: String) {}
            @Deprecated("Deprecated in Java")
            override fun onStatusChanged(provider: String?, status: Int, extras: android.os.Bundle?) {}
        }
        try {
            for (p in providers) runCatching { lm.requestLocationUpdates(p, 500L, 0f, listener, Looper.getMainLooper()) }
            withTimeoutOrNull(timeoutMs) { precise.await() }
        } finally {
            lm.removeUpdates(listener)
        }
        return best
    }

    /** True when only the approximate location was allowed (Android 12's «تقريبي» choice). */
    fun onlyApproximate(context: Context): Boolean =
        ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED

    /** True when the point can be served (a little wider than the Palestine outline). */
    fun inBounds(lat: Double, lon: Double) = lat in 29.3..33.5 && lon in 34.0..36.0

    /** Exact GPS place named after its Arabic village / neighbourhood. */
    suspend fun locatePlace(context: Context): Result<City> {
        val loc = current(context) ?: return Result.failure(Exception("تعذّر تحديد موقعك — تأكد من تشغيل خدمة الموقع وحاول مجدداً"))
        if (!inBounds(loc.latitude, loc.longitude)) return Result.failure(Exception("موقعك الحالي خارج فلسطين"))
        val (name, area) = PlacesRepository.reverse(loc.latitude, loc.longitude)
        // A rough position cannot name a village for sure.
        val shown = name?.let { if (loc.accuracy > ROUGH_M) "قرب $it" else it }
        val place = placeAt(shown, loc.latitude, loc.longitude, PlaceKind.GPS, area, loc.accuracy.toInt())
        return Result.success(Prefs(context.applicationContext).applyFix(place))
    }
}

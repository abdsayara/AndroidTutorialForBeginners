package ps.weather.work

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import ps.weather.MainActivity
import ps.weather.R
import ps.weather.data.CurrencyRepository
import ps.weather.data.Http
import ps.weather.data.Prefs
import ps.weather.data.RainWatchRepository
import ps.weather.data.AlertType
import ps.weather.data.AlertRecord
import ps.weather.data.AlertLevel
import ps.weather.data.WeatherRepository
import ps.weather.data.summarize
import ps.weather.ui.deg
import ps.weather.ui.weatherText
import ps.weather.widget.WeatherWidget
import java.time.Duration
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.util.concurrent.TimeUnit

/**
 * Every 30 minutes: reads the selected place's forecast, warns once when rain is due
 * within the hour (the 15-minute nowcast), and redraws the home-screen widget.
 */
class RainSoonWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        Http.init(applicationContext)
        val prefs = Prefs(applicationContext)
        val place = prefs.selectedPlace()
        val fetched = runCatching { WeatherRepository.forecast(place.lat, place.lon) }.getOrNull() ?: return Result.success()
        val fc = fetched.value
        WeatherWidget.render(applicationContext, place, fc)
        // The other widgets (tomorrow, currency, prayer times, warnings), when any is on the home screen.
        runCatching { ps.weather.widget.InfoWidgets.update(applicationContext, place, fc) }
        if (fetched.fromCache || !prefs.rainSoonEnabled) return Result.success()

        // «المطر قادم» comes only from the radar: rain seen moving towards the place, not a model's guess.
        val w = RainWatchRepository.watch(place.lat, place.lon) ?: return Result.success()
        val fresh = w.at?.let { java.time.Duration.between(it, java.time.Instant.now()).toMinutes() <= 30 } ?: false
        val startsSoon = fresh && w.state == "soon" && !w.tail && !w.weak && w.minutes in 1..60
        // One warning per shower: not again within 3 hours of the last one.
        val quiet = System.currentTimeMillis() - prefs.lastRainSoonAt > 3 * 3600 * 1000L
        if (startsSoon && quiet) {
            val text = buildString {
                append("يُظهر الرادار أمطاراً تقترب، ويُتوقع نزولها خلال نحو ${w.minutes} دقيقة")
                if (w.from != null) append("، قادمة من ${w.from}")
                append(".")
            }
            prefs.lastRainSoonAt = System.currentTimeMillis()
            DailyWorkers.post(applicationContext, 7001, "المطر قادم · ${place.name}", text, DailyWorkers.CHANNEL_RAIN)
            // Kept in «التنبيهات السابقة» too.
            prefs.addAlert(
                AlertRecord("rainsoon_${place.id}_${prefs.lastRainSoonAt / 60000}", AlertType.RAIN, AlertLevel.INFO, "المطر قادم", text, place.name, prefs.lastRainSoonAt),
            )
        }
        return Result.success()
    }
}

/** Once a day around 7:00: the morning in one notification. */
class MorningWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        Http.init(applicationContext)
        val prefs = Prefs(applicationContext)
        val today = LocalDate.now().toString()
        if (!prefs.morningEnabled || prefs.lastMorningDate == today) return Result.success()
        // Too late in the day (the phone was off at 7): skip rather than say "good morning" at noon.
        if (LocalTime.now().isAfter(LocalTime.of(10, 30))) return Result.success()
        val place = prefs.selectedPlace()
        val fetched = runCatching { WeatherRepository.forecast(place.lat, place.lon) }.getOrNull() ?: return Result.retry()
        if (fetched.fromCache) return Result.retry()
        val fc = fetched.value
        prefs.lastMorningDate = today
        WeatherWidget.render(applicationContext, place, fc)
        val body = "${deg(fc.current.temp)} الآن، ${weatherText(fc.current.code)}. ${summarize(fc)}"
        DailyWorkers.post(applicationContext, 7002, "صباح الخير · ${place.name}", body, DailyWorkers.CHANNEL_MORNING)
        // Kept in «التنبيهات السابقة» too.
        prefs.addAlert(AlertRecord("morning_$today", AlertType.MORNING, AlertLevel.INFO, "صباح الخير", body, place.name, System.currentTimeMillis()))
        return Result.success()
    }
}

/** Once a day around 9:00, when turned on: the dollar and the dinar in shekels, and the change from the day before. */
class CurrencyWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        Http.init(applicationContext)
        val prefs = Prefs(applicationContext)
        val today = LocalDate.now().toString()
        if (!prefs.currencyEnabled || prefs.lastCurrencyDate == today) return Result.success()
        if (LocalTime.now().isAfter(LocalTime.of(12, 0))) return Result.success()
        val fetched = runCatching { CurrencyRepository.latest() }.getOrNull() ?: return Result.retry()
        if (fetched.fromCache) return Result.retry()
        val r = fetched.value
        fun part(name: String, now: Double?, before: Double?): String? {
            now ?: return null
            val diff = if (before == null) 0.0 else now - before
            val change = if (kotlin.math.abs(diff) < 0.005) "" else " (${if (diff > 0) "▲" else "▼"} ${String.format(java.util.Locale.US, "%.2f", kotlin.math.abs(diff))})"
            return "$name ${String.format(java.util.Locale.US, "%.2f", now)} ₪$change"
        }
        val body = listOfNotNull(
            part("الدولار", r.usd?.mid ?: r.ilsPer["USD"], r.usdBefore),
            part("الدينار", r.jod?.mid ?: r.ilsPer["JOD"], r.jodBefore),
        ).joinToString(" · ")
        if (body.isEmpty()) return Result.retry()
        prefs.lastCurrencyDate = today
        DailyWorkers.post(applicationContext, 7003, "أسعار العملات اليوم", body, DailyWorkers.CHANNEL_CURRENCY)
        return Result.success()
    }
}

/**
 * «البحر» alerts, every three hours when turned on: once a day when the sea turns rough (today or
 * tonight), and in the evening when tomorrow morning is calm enough for fishing.
 */
class SeaWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        Http.init(applicationContext)
        val prefs = Prefs(applicationContext)
        if (!prefs.seaRoughAlert && !prefs.seaCalmAlert) return Result.success()
        val place = prefs.selectedPlace()
        val fetched = runCatching { ps.weather.data.WellsSeaRepository.sea(prefs.seaSpot, place.lat, place.lon) }.getOrNull() ?: return Result.retry()
        if (fetched.fromCache) return Result.retry()
        val sea = fetched.value
        val today = LocalDate.now().toString()
        fun m(v: Double) = String.format(java.util.Locale.US, "%.1f", v)
        if (prefs.seaRoughAlert && prefs.lastSeaRough != today && (sea.todayMax > 1.5 || sea.now.wave > 1.5)) {
            prefs.lastSeaRough = today
            val wind = sea.now.wind?.let { " ورياح ${sea.now.dir} $it كم/س" } ?: ""
            DailyWorkers.post(applicationContext, 7004, "البحر مضطرب · ${sea.spot.name}", "موج حتى ${m(sea.todayMax)} م$wind. انتبه إن كنت تنوي الإبحار.", DailyWorkers.CHANNEL_SEA)
        }
        val tomorrow = LocalDate.now().plusDays(1).toString()
        val best = sea.best
        if (prefs.seaCalmAlert && prefs.lastSeaCalm != tomorrow && LocalTime.now().isAfter(LocalTime.of(16, 0)) && best != null && best.date == tomorrow) {
            prefs.lastSeaCalm = tomorrow
            DailyWorkers.post(applicationContext, 7005, "يوم صيد هادئ غداً · ${sea.spot.name}", "من ${best.from} حتى ${best.to}: موج ${m(best.wave)} م ورياح ${best.wind} كم/س.", DailyWorkers.CHANNEL_SEA)
        }
        return Result.success()
    }
}

object DailyWorkers {
    val CHANNEL_MORNING = Tone.id("morning_summary")
    val CHANNEL_RAIN = Tone.id("rain_soon")
    val CHANNEL_CURRENCY = Tone.id("currency_daily")
    val CHANNEL_SEA = Tone.id("sea_state")

    fun ensureChannels(ctx: Context) {
        Tone.ensure(ctx, "morning_summary", "الملخص الصباحي")
        Tone.ensure(ctx, "currency_daily", "أسعار العملات")
        Tone.ensure(ctx, "rain_soon", "المطر قادم")
        Tone.ensure(ctx, "sea_state", "البحر")
    }

    fun schedule(ctx: Context) {
        val online = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
        val wm = WorkManager.getInstance(ctx)
        wm.enqueueUniquePeriodicWork(
            "rain_soon", ExistingPeriodicWorkPolicy.KEEP,
            PeriodicWorkRequestBuilder<RainSoonWorker>(30, TimeUnit.MINUTES).setConstraints(online).build(),
        )
        // First run at the next 7:00, then daily (WorkManager may run it a little later).
        val now = LocalDateTime.now()
        var next = now.toLocalDate().atTime(7, 0)
        if (!next.isAfter(now)) next = next.plusDays(1)
        wm.enqueueUniquePeriodicWork(
            "morning", ExistingPeriodicWorkPolicy.KEEP,
            PeriodicWorkRequestBuilder<MorningWorker>(1, TimeUnit.DAYS)
                .setInitialDelay(Duration.between(now, next).toMinutes(), TimeUnit.MINUTES)
                .setConstraints(online)
                .build(),
        )
        // The currency notification: first at the next 9:00, then daily.
        var nine = now.toLocalDate().atTime(9, 0)
        if (!nine.isAfter(now)) nine = nine.plusDays(1)
        wm.enqueueUniquePeriodicWork(
            "currency", ExistingPeriodicWorkPolicy.KEEP,
            PeriodicWorkRequestBuilder<CurrencyWorker>(1, TimeUnit.DAYS)
                .setInitialDelay(Duration.between(now, nine).toMinutes(), TimeUnit.MINUTES)
                .setConstraints(online)
                .build(),
        )
        wm.enqueueUniquePeriodicWork(
            "sea", ExistingPeriodicWorkPolicy.KEEP,
            PeriodicWorkRequestBuilder<SeaWorker>(3, TimeUnit.HOURS).setConstraints(online).build(),
        )
        PrayerAlarms.schedule(ctx)
    }

    fun post(ctx: Context, id: Int, title: String, body: String, channel: String) {
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return
        ensureChannels(ctx)
        val open = PendingIntent.getActivity(
            ctx, id, Intent(ctx, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val n = NotificationCompat.Builder(ctx, channel)
            .setSmallIcon(R.drawable.ic_stat_weather)
            .setContentTitle(ps.weather.i18n.tr(title))
            .setContentText(ps.weather.i18n.tr(body))
            .setStyle(NotificationCompat.BigTextStyle().bigText(ps.weather.i18n.tr(body)))
            .setContentIntent(open)
            .setAutoCancel(true)
            .build()
        runCatching { NotificationManagerCompat.from(ctx).notify(id, n) }
    }
}

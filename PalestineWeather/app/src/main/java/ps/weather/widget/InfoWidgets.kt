package ps.weather.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import ps.weather.MainActivity
import ps.weather.R
import ps.weather.data.AlertLevel
import ps.weather.data.City
import ps.weather.data.CurrencyRepository
import ps.weather.data.Forecast
import ps.weather.data.Http
import ps.weather.data.Prefs
import ps.weather.data.PrayerRepository
import ps.weather.data.ServerAlerts
import ps.weather.data.WeatherRepository
import ps.weather.ui.arabicDayName
import ps.weather.ui.weatherText
import java.time.LocalTime
import java.time.ZoneId
import java.util.Locale
import kotlin.math.roundToInt

/*
 * The widgets the user can add beside «الطقس الآن», each its own choice in the launcher's list:
 * tomorrow's weather, the currencies, the prayer times and the warnings. They share one layout
 * and are redrawn by the 30-minute check (and at once when one is added).
 */

class TomorrowWidget : InfoWidget()
class CurrencyWidget : InfoWidget()
class PrayerWidget : InfoWidget()
class AlertsWidget : InfoWidget()

/** A newly added widget: fill it now rather than wait for the next check. */
open class InfoWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = InfoWidgets.refreshSoon(context)
}

/** Fetches what the info widgets show and draws them (the network part runs as soon as there is a connection). */
class InfoWidgetWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        Http.init(applicationContext)
        InfoWidgets.update(applicationContext)
        return Result.success()
    }
}

object InfoWidgets {
    private val HEBRON: ZoneId = ZoneId.of("Asia/Hebron")

    fun refreshSoon(context: Context) {
        WorkManager.getInstance(context).enqueueUniqueWork(
            "info_widgets_now", ExistingWorkPolicy.REPLACE,
            OneTimeWorkRequestBuilder<InfoWidgetWorker>()
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build(),
        )
    }

    private fun ids(context: Context, cls: Class<*>): IntArray =
        AppWidgetManager.getInstance(context).getAppWidgetIds(ComponentName(context, cls))

    /** Redraws every info widget on the home screen; [fc] is the selected place's forecast when the caller already has it. */
    suspend fun update(context: Context, place: City? = null, fc: Forecast? = null) {
        val prefs = Prefs(context)
        if (ids(context, TomorrowWidget::class.java).isNotEmpty()) {
            val p = place ?: prefs.selectedPlace()
            val f = fc ?: runCatching { WeatherRepository.forecast(p.lat, p.lon).value }.getOrNull()
            if (f != null) tomorrow(context, p, f)
        }
        if (ids(context, PrayerWidget::class.java).isNotEmpty()) prayer(context)
        if (ids(context, CurrencyWidget::class.java).isNotEmpty()) {
            runCatching { CurrencyRepository.latest().value }.getOrNull()?.let { currency(context, it) }
        }
        if (ids(context, AlertsWidget::class.java).isNotEmpty()) alerts(context, prefs)
    }

    private fun draw(
        context: Context, cls: Class<*>, kind: String, place: String, title: String, body: String,
        background: Int, open: String?,
    ) {
        val ids = ids(context, cls)
        if (ids.isEmpty()) return
        val views = RemoteViews(context.packageName, R.layout.widget_info).apply {
            setTextViewText(R.id.widget_kind, kind)
            setTextViewText(R.id.widget_place, place)
            setTextViewText(R.id.widget_title, title)
            setTextViewText(R.id.widget_body, body)
            setInt(R.id.widget_root, "setBackgroundResource", background)
            val intent = Intent(context, MainActivity::class.java).apply { open?.let { putExtra("open", it) } }
            setOnClickPendingIntent(
                R.id.widget_root,
                PendingIntent.getActivity(
                    context, cls.name.hashCode(), intent,
                    PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
                ),
            )
        }
        AppWidgetManager.getInstance(context).updateAppWidget(ids, views)
    }

    private fun deg(v: Double) = "${v.roundToInt()}°"

    /** «شو نابلس بكرة»: tomorrow's sky, high and low, and the rain. */
    private fun tomorrow(context: Context, place: City, fc: Forecast) {
        val d = fc.days.getOrNull(1) ?: return
        val rain = if (d.precipProbMax >= 20) {
            "احتمال المطر ${d.precipProbMax}٪" + if (d.precipSum >= 1) " · نحو ${d.precipSum.roundToInt()} ملم" else ""
        } else "لا مطر متوقعاً"
        val wind = if (d.windMax >= 40) "\nرياح حتى ${d.windMax.roundToInt()} كم/س" else ""
        val bg = when (d.code) {
            in 51..67, in 80..82, in 95..99 -> R.drawable.widget_bg_rain
            3, 45, 48, in 71..77, 85, 86 -> R.drawable.widget_bg_cloudy
            else -> R.drawable.widget_bg_day
        }
        draw(
            context, TomorrowWidget::class.java, "غداً · ${arabicDayName(d.date)}", place.name,
            "${deg(d.max)} / ${deg(d.min)} · ${weatherText(d.code)}",
            "العظمى ${deg(d.max)} والصغرى ${deg(d.min)}\n$rain$wind",
            bg, null,
        )
    }

    /** The day's prayer times, with the next one on top. */
    private fun prayer(context: Context) {
        val day = PrayerRepository.day(java.time.LocalDate.now(HEBRON))
        val now = LocalTime.now(HEBRON)
        val prayers = day.times.filter { it.first != "الشروق" }
        val next = prayers.firstOrNull { it.second.isAfter(now) } ?: prayers.first()
        fun t(x: LocalTime) = String.format(Locale.US, "%d:%02d", x.hour, x.minute)
        val rows = day.times.joinToString("\n") { (n, x) -> if (n == next.first) "◂ $n ${t(x)}" else "$n ${t(x)}" }
        draw(
            context, PrayerWidget::class.java, "مواعيد الصلاة", day.hijri,
            "${next.first} ${t(next.second)}", rows, R.drawable.widget_bg_night, "PRAYER",
        )
    }

    /** The dollar, the dinar and the euro in shekels, with the change from the day before. */
    private fun currency(context: Context, r: ps.weather.data.Rates) {
        fun fmt(v: Double) = String.format(Locale.US, "%.2f", v)
        fun line(name: String, now: Double?, before: Double?): String? {
            now ?: return null
            val diff = if (before == null) 0.0 else now - before
            val change = if (kotlin.math.abs(diff) < 0.005) "" else "  ${if (diff > 0) "▲" else "▼"} ${fmt(kotlin.math.abs(diff))}"
            return "$name ${fmt(now)} ₪$change"
        }
        val usd = r.usd?.mid ?: r.ilsPer["USD"]
        val rows = listOfNotNull(
            line("الدينار", r.jod?.mid ?: r.ilsPer["JOD"], r.jodBefore),
            line("اليورو", r.ilsPer["EUR"], null),
        )
        draw(
            context, CurrencyWidget::class.java, "أسعار العملات", r.bulletinDate ?: "",
            usd?.let { line("الدولار", it, r.usdBefore) } ?: "—",
            rows.joinToString("\n"), R.drawable.widget_bg_day, "CURRENCY",
        )
    }

    /** Warnings of the last day and a half: Palestine's (floods, heavy rain…) and the chosen place's own. */
    private suspend fun alerts(context: Context, prefs: Prefs) {
        runCatching { ServerAlerts.fetch() }.getOrNull()?.forEach { prefs.addAlert(it) }
        val since = System.currentTimeMillis() - 36 * 3600 * 1000L
        val list = prefs.alerts()
            .filter { it.time >= since && it.level != AlertLevel.INFO }
            .sortedWith(compareByDescending<ps.weather.data.AlertRecord> { it.level.ordinal }.thenByDescending { it.time })
            .distinctBy { it.title }
        if (list.isEmpty()) {
            draw(
                context, AlertsWidget::class.java, "التحذيرات", prefs.selectedPlace().name,
                "لا تحذيرات حالياً ✓", "سنعرض هنا أي تحذير من السيول أو الأمطار الغزيرة أو الصقيع أو الحر أو الرياح.",
                R.drawable.widget_bg_cloudy, "ALERTS",
            )
            return
        }
        val top = list.first()
        val more = list.drop(1).take(3).joinToString("\n") { "• ${it.title}" }
        draw(
            context, AlertsWidget::class.java, "التحذيرات", if (list.size > 1) "${list.size} تحذيرات" else top.level.label,
            top.title, listOf(top.body, more).filter { it.isNotBlank() }.joinToString("\n"),
            if (top.level == AlertLevel.HIGH) R.drawable.widget_bg_alert else R.drawable.widget_bg_rain, "ALERTS",
        )
    }
}

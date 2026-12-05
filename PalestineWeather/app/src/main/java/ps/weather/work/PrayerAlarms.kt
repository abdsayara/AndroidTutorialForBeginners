package ps.weather.work

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import ps.weather.data.Prefs
import ps.weather.data.PrayerRepository
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId

/**
 * «أوقات الصلاة»: a notification a quarter of an hour before each prayer the person chose (off
 * until they turn it on). One alarm at a time: when it rings, the notification is posted and the
 * next prayer's alarm is set. The times are the app's own timetable (no network).
 */
object PrayerAlarms {
    const val CHANNEL = "prayer_times"
    /** How long before the prayer the notification comes. */
    const val LEAD_MINUTES = 15L
    /** The prayers that can be chosen (sunrise is not one). */
    val PRAYERS = listOf("الفجر", "الظهر", "العصر", "المغرب", "العشاء")
    private val HEBRON: ZoneId = ZoneId.of("Asia/Hebron")

    /** The next chosen prayer whose notification time is still ahead: (name, prayer time). */
    fun next(chosen: Set<String>, now: LocalDateTime = LocalDateTime.now(HEBRON)): Pair<String, LocalDateTime>? {
        for (d in 0L..2L) {
            val date: LocalDate = now.toLocalDate().plusDays(d)
            PrayerRepository.day(date).times
                .filter { it.first in chosen }
                .map { (name, t: LocalTime) -> name to date.atTime(t) }
                .firstOrNull { it.second.minusMinutes(LEAD_MINUTES).isAfter(now) }
                ?.let { return it }
        }
        return null
    }

    private fun intent(ctx: Context) = PendingIntent.getBroadcast(
        ctx, 7100, Intent(ctx, PrayerReceiver::class.java),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    /** Can the alarm ring on the minute? (Android 12+ asks the person to allow it.) */
    fun exact(ctx: Context): Boolean =
        Build.VERSION.SDK_INT < 31 || ctx.getSystemService(AlarmManager::class.java).canScheduleExactAlarms()

    /** Sets the alarm for the next chosen prayer, or clears it when the notification is off. */
    fun schedule(ctx: Context) {
        val am = ctx.getSystemService(AlarmManager::class.java)
        val prefs = Prefs(ctx)
        val pi = intent(ctx)
        am.cancel(pi)
        if (!prefs.prayerEnabled) return
        val (_, at) = next(prefs.prayerChosen) ?: return
        val millis = at.minusMinutes(LEAD_MINUTES).atZone(HEBRON).toInstant().toEpochMilli()
        // Without leave for exact alarms, Android may ring a few minutes late: still before the prayer.
        if (exact(ctx)) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, millis, pi)
        else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, millis, pi)
    }

    fun ensureChannel(ctx: Context) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CHANNEL) == null) {
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "أوقات الصلاة", NotificationManager.IMPORTANCE_DEFAULT))
        }
    }

    /** "2:28 م" */
    fun clock(t: LocalTime): String {
        val h = t.hour % 12
        return "${if (h == 0) 12 else h}:${"%02d".format(t.minute)} ${if (t.hour < 12) "ص" else "م"}"
    }
}

/** The prayer alarm rang: the notification, then the next alarm. */
class PrayerReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val prefs = Prefs(context)
        if (prefs.prayerEnabled) {
            // The prayer this alarm was set for: the first chosen one still ahead of now.
            val now = LocalDateTime.now(ZoneId.of("Asia/Hebron"))
            val due = PrayerAlarms.next(prefs.prayerChosen, now.minusMinutes(PrayerAlarms.LEAD_MINUTES + 5))
            if (due != null && !due.second.isBefore(now)) {
                PrayerAlarms.ensureChannel(context)
                DailyWorkers.post(
                    context, 7101,
                    "صلاة ${due.first} بعد ربع ساعة",
                    "عند الساعة ${PrayerAlarms.clock(due.second.toLocalTime())} · ${prefs.selectedPlace().name}",
                    PrayerAlarms.CHANNEL,
                )
            }
        }
        PrayerAlarms.schedule(context)
    }
}

/** After a restart, an update or a change of the clock, the alarm is set again. */
class PrayerRescheduler : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        PrayerAlarms.schedule(context)
        // The prayer widget's own alarm too (a restart clears alarms; a new clock moves the times).
        ps.weather.widget.InfoWidgets.prayerNow(context)
    }
}

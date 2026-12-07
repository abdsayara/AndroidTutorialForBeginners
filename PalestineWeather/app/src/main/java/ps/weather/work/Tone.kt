package ps.weather.work

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.ContentResolver
import android.content.Context
import android.media.AudioAttributes
import android.net.Uri
import ps.weather.R

/**
 * «طقس الوطن»'s own notification tone (res/raw/watan_tone): a raindrop, then a short rising chime.
 * Android fixes a channel's sound when it is made, so the channels carrying it have new ids
 * and the old ones (without it) are removed.
 */
object Tone {
    private const val SUFFIX = "_tone1"
    private val OLD = listOf("weather_alerts", "rain_soon", "prayer_times", "morning_summary", "currency_daily")

    fun uri(ctx: Context): Uri = Uri.parse("${ContentResolver.SCHEME_ANDROID_RESOURCE}://${ctx.packageName}/${R.raw.watan_tone}")

    /** The channel id that carries the tone. */
    fun id(base: String) = base + SUFFIX

    /** Makes the channel (with the tone) once, and drops the old one of the same kind. */
    fun ensure(ctx: Context, base: String, name: String, importance: Int = NotificationManager.IMPORTANCE_DEFAULT) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        OLD.forEach { old -> if (nm.getNotificationChannel(old) != null) runCatching { nm.deleteNotificationChannel(old) } }
        if (nm.getNotificationChannel(id(base)) != null) return
        val ch = NotificationChannel(id(base), name, importance)
        ch.setSound(
            uri(ctx),
            AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build(),
        )
        ch.enableVibration(true)
        nm.createNotificationChannel(ch)
    }

    /** Plays the tone once (the «استمع للنغمة» button). */
    fun play(ctx: Context) {
        runCatching {
            val p = android.media.MediaPlayer.create(ctx, R.raw.watan_tone) ?: return
            p.setOnCompletionListener { it.release() }
            p.start()
        }
    }
}

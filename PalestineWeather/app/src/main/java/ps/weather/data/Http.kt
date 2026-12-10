package ps.weather.data

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlin.coroutines.AbstractCoroutineContextElement
import kotlin.coroutines.CoroutineContext
import kotlin.coroutines.coroutineContext
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/** A value plus where it came from: the network, or the on-disk copy of the last good response. */
data class Fetched<T>(val value: T, val fromCache: Boolean, val savedAt: Long) {
    fun <R> map(transform: (T) -> R): Fetched<R> = Fetched(transform(value), fromCache, savedAt)
}

/**
 * Tiny HTTP client. Every successful response is written to disk so the app keeps
 * working offline (connectivity is often unreliable): when a request fails, the last
 * saved copy is returned and flagged as [Fetched.fromCache].
 */
/**
 * While this is in the coroutine context, [Http.get] answers only from the saved copy (and only one
 * younger than [maxAgeMs]) without touching the network: screens show it at once, then refresh.
 */
class CacheOnly(val maxAgeMs: Long) : AbstractCoroutineContextElement(Key) {
    companion object Key : CoroutineContext.Key<CacheOnly>
}

/** Thrown in [CacheOnly] mode when there is no fresh enough saved copy. */
class NotCached : IOException("not cached")

object Http {
    private lateinit var dir: File

    fun init(context: Context) {
        dir = File(context.filesDir, "http-cache").apply { mkdirs() }
    }

    suspend fun get(url: String, cacheKey: String): Fetched<String> = withContext(Dispatchers.IO) {
        val file = File(dir, cacheKey.replace(Regex("[^A-Za-z0-9_.-]"), "_") + ".cache")
        coroutineContext[CacheOnly]?.let { only ->
            val age = System.currentTimeMillis() - file.lastModified()
            if (!file.exists() || age > only.maxAgeMs) throw NotCached()
            return@withContext Fetched(file.readText(), fromCache = false, savedAt = file.lastModified())
        }
        try {
            val body = download(url)
            file.writeText(body)
            Fetched(body, fromCache = false, savedAt = System.currentTimeMillis())
        } catch (e: Exception) {
            if (file.exists()) Fetched(file.readText(), fromCache = true, savedAt = file.lastModified())
            else throw e
        }
    }

    private const val MAX_TEXT = 4 * 1024 * 1024

    /** Reads a response, refusing one larger than [max] bytes: a wrong or hostile answer must not exhaust the phone's memory. */
    fun readCapped(input: java.io.InputStream, max: Int): ByteArray {
        val out = java.io.ByteArrayOutputStream()
        val buf = ByteArray(16 * 1024)
        while (true) {
            val n = input.read(buf)
            if (n < 0) break
            if (out.size() + n > max) throw IOException("response too large")
            out.write(buf, 0, n)
        }
        return out.toByteArray()
    }

    private fun download(url: String): String {
        // Only encrypted connections: the app never talks to a server in the clear.
        if (!url.startsWith("https://")) throw IOException("not https")
        val conn = URL(url).openConnection() as HttpURLConnection
        try {
            conn.connectTimeout = 8_000
            conn.readTimeout = 15_000
            conn.setRequestProperty("User-Agent", "PalestineWeather/1.0 (Android)")
            val code = conn.responseCode
            if (code !in 200..299) throw IOException("HTTP $code")
            return String(conn.inputStream.use { readCapped(it, MAX_TEXT) }, Charsets.UTF_8)
        } finally {
            conn.disconnect()
        }
    }
}

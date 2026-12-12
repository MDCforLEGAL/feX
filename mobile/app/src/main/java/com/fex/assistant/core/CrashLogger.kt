package com.fex.assistant.core

import android.content.Context
import android.os.Build
import com.fex.assistant.BuildConfig
import org.json.JSONObject
import java.io.File
import java.io.PrintWriter
import java.io.StringWriter
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Writes unhandled exceptions and manual errors to local .log files.
 * Secrets are stripped before a line is written.
 */
object CrashLogger {

    private const val MAX_FILE_BYTES = 512 * 1024L

    /** Called after a crash record is written. Set by the Application class. */
    var onCrash: ((Map<String, String>) -> Unit)? = null

    private var context: Context? = null
    private var previousHandler: Thread.UncaughtExceptionHandler? = null
    private val stamp = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSSZ", Locale.US)

    fun install(appContext: Context) {
        context = appContext.applicationContext
        previousHandler = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, error ->
            log("error", "uncaught: ${error.javaClass.simpleName}: ${error.message}", error, mapOf("thread" to thread.name))
            runCatching { onCrash?.invoke(buildReport("uncaught: ${error.message}", error)) }
            previousHandler?.uncaughtException(thread, error)
        }
    }

    fun dir(): File {
        val base = context?.getExternalFilesDir(null) ?: context?.filesDir
        val dir = File(base ?: File(System.getProperty("java.io.tmpdir") ?: "."), "logs")
        if (!dir.exists()) dir.mkdirs()
        return dir
    }

    fun log(level: String, message: String, error: Throwable? = null, extra: Map<String, String> = emptyMap()) {
        val entry = JSONObject()
        entry.put("ts", stamp.format(Date()))
        entry.put("level", level)
        entry.put("message", sanitize(message))
        if (error != null) {
            val writer = StringWriter()
            error.printStackTrace(PrintWriter(writer))
            entry.put("stack", sanitize(writer.toString()))
        }
        val ctx = JSONObject()
        for ((key, value) in extra) ctx.put(key, sanitize(value))
        entry.put("context", ctx)
        entry.put("app", "feX-android ${BuildConfig.VERSION_NAME}")
        entry.put("device", "${Build.MANUFACTURER} ${Build.MODEL} Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})")
        try {
            val file = File(dir(), "fex-${SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())}.log")
            if (file.exists() && file.length() > MAX_FILE_BYTES) file.delete()
            file.appendText(entry.toString() + "\n")
        } catch (_: Exception) {
            // Logging must never crash the app.
        }
    }

    fun logError(message: String, error: Throwable? = null, extra: Map<String, String> = emptyMap()) =
        log("error", message, error, extra)

    fun sanitize(text: String): String {
        var out = text
        out = out.replace(Regex("gh[pousr]_[A-Za-z0-9]{20,}"), "[redacted-token]")
        out = out.replace(Regex("(?i)(bearer\\s+)[A-Za-z0-9._~+/=-]{8,}"), "$1[redacted]")
        out = out.replace(Regex("(?i)(\"?(token|password|secret|authorization|code)\"?\\s*[:=]\\s*\"?)([^\"\\s,}\\]]+)"), "$1[redacted]")
        return out
    }

    /** Last n log lines, newest first. */
    fun recent(n: Int = 60): List<String> {
        val files = dir().listFiles { f -> f.name.endsWith(".log") }?.sortedByDescending { it.lastModified() } ?: return emptyList()
        val lines = mutableListOf<String>()
        for (file in files) {
            runCatching { lines.addAll(file.readLines().reversed()) }
            if (lines.size >= n) break
        }
        return lines.take(n)
    }

    /** Build a crash record for the GitHub reporter. */
    fun buildReport(message: String = "Manual report from the feX app", error: Throwable? = null): Map<String, String> {
        val record = LinkedHashMap<String, String>()
        record["name"] = error?.javaClass?.simpleName ?: "FeXReport"
        record["message"] = sanitize(message)
        record["stack"] = error?.let {
            val writer = StringWriter()
            it.printStackTrace(PrintWriter(writer))
            sanitize(writer.toString())
        } ?: recent(30).joinToString("\n")
        record["device"] = "${Build.MANUFACTURER} ${Build.MODEL}"
        record["android"] = "Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})"
        record["app"] = "feX-android ${BuildConfig.VERSION_NAME}"
        record["ts"] = stamp.format(Date())
        return record
    }
}

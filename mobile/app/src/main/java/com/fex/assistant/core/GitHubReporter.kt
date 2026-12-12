package com.fex.assistant.core

import android.os.Handler
import android.os.Looper
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/**
 * Sends crash records to the project GitHub Issues page.
 * Works with a token (REST API) or with a pre-filled issue URL (no token).
 */
object GitHubReporter {

    data class Outcome(val submitted: Boolean, val url: String, val detail: String)

    fun title(record: Map<String, String>): String =
        "[crash] ${record["name"] ?: "feX"}: ${record["message"] ?: "unknown error"}".take(120)

    fun body(record: Map<String, String>): String = buildString {
        appendLine("### What happened")
        appendLine()
        appendLine("```")
        appendLine(record["message"] ?: "no message")
        appendLine("```")
        appendLine()
        appendLine("### Stack trace / recent log")
        appendLine()
        appendLine("```")
        appendLine((record["stack"] ?: "no stack trace").take(6000))
        appendLine("```")
        appendLine()
        appendLine("### Environment")
        appendLine()
        appendLine("- Client: ${record["app"] ?: "feX-android"}")
        appendLine("- Device: ${record["device"] ?: "unknown"}")
        appendLine("- Android: ${record["android"] ?: "unknown"}")
        appendLine("- Time: ${record["ts"] ?: "unknown"}")
        appendLine()
        appendLine("<!-- Sent from the feX Android error reporter. Secrets were removed. -->")
    }

    /** One-click fallback URL that needs no token. */
    fun issueUrl(repo: String, record: Map<String, String>): String {
        val safeRepo = repo.ifBlank { Prefs.DEFAULT_REPO }.trim()
        val query = "title=" + encode(title(record)) + "&body=" + encode(body(record)) + "&labels=" + encode("bug,crash")
        return "https://github.com/$safeRepo/issues/new?$query"
    }

    /**
     * Submit through the GitHub REST API when a token exists.
     * The callback always runs on the main thread.
     */
    fun submit(repo: String, token: String?, record: Map<String, String>, onDone: (Outcome) -> Unit) {
        val main = Handler(Looper.getMainLooper())
        if (token.isNullOrBlank()) {
            main.post { onDone(Outcome(false, issueUrl(repo, record), "no token, opened prefilled issue URL")) }
            return
        }
        val safeRepo = repo.ifBlank { Prefs.DEFAULT_REPO }.trim()
        Thread {
            var outcome = Outcome(false, issueUrl(safeRepo, record), "request failed")
            runCatching {
                val connection = URL("https://api.github.com/repos/$safeRepo/issues").openConnection() as HttpURLConnection
                connection.requestMethod = "POST"
                connection.connectTimeout = 15_000
                connection.readTimeout = 15_000
                connection.doOutput = true
                connection.setRequestProperty("Authorization", "Bearer $token")
                connection.setRequestProperty("Accept", "application/vnd.github+json")
                connection.setRequestProperty("Content-Type", "application/json")
                connection.setRequestProperty("User-Agent", "feX-android")
                val payload = JSONObject().apply {
                    put("title", title(record))
                    put("body", body(record))
                    put("labels", org.json.JSONArray(listOf("bug", "crash")))
                }
                connection.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }
                val code = connection.responseCode
                if (code in 200..299) {
                    val response = connection.inputStream.bufferedReader().readText()
                    val htmlUrl = runCatching { JSONObject(response).optString("html_url") }.getOrNull()
                    outcome = Outcome(true, htmlUrl ?: issueUrl(safeRepo, record), "issue created")
                } else {
                    outcome = Outcome(false, issueUrl(safeRepo, record), "GitHub returned $code")
                }
                connection.disconnect()
            }.onFailure { error ->
                CrashLogger.logError("GitHub issue submit failed", error)
                outcome = Outcome(false, issueUrl(safeRepo, record), error.message ?: "network error")
            }
            main.post { onDone(outcome) }
        }.apply { isDaemon = true }.start()
    }

    private fun encode(text: String): String = URLEncoder.encode(text, "UTF-8")
}

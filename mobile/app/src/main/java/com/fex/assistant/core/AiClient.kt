package com.fex.assistant.core

import android.content.Context
import android.os.Handler
import android.os.Looper
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * Bring-your-own-key AI on the phone.
 * Used when the PC is unreachable but the user has a key saved on the phone.
 * Same providers and prompt as the Windows agent.
 */
object AiClient {

    const val SYSTEM_PROMPT =
        "You are feX, a calm and precise assistant. Answer in the same language the user writes in. " +
            "Keep answers short: two sentences at most unless the user asks for detail. " +
            "Do not invent actions."

    data class Config(val provider: String, val model: String, val endpoint: String)

    data class Result(val ok: Boolean, val text: String = "", val code: String = "ok", val error: String = "")

    val PROVIDERS: Map<String, Array<String>> = linkedMapOf(
        // provider -> [label, default model, default endpoint, needs key]
        "gemini" to arrayOf("Google Gemini", "gemini-2.0-flash", "https://generativelanguage.googleapis.com/v1beta", "true"),
        "openai" to arrayOf("OpenAI", "gpt-4o-mini", "https://api.openai.com/v1", "true"),
        "groq" to arrayOf("Groq", "llama-3.3-70b-versatile", "https://api.groq.com/openai/v1", "true"),
        "ollama" to arrayOf("Ollama (local)", "llama3.1", "http://127.0.0.1:11434/v1", "false"),
    )

    fun providerIds(): List<String> = PROVIDERS.keys.toList()

    fun labelOf(provider: String): String = PROVIDERS[provider]?.get(0) ?: provider

    fun normalize(provider: String?, model: String?, endpoint: String?): Config {
        val id = if (provider != null && PROVIDERS.containsKey(provider)) provider else "gemini"
        val preset = PROVIDERS.getValue(id)
        return Config(
            provider = id,
            model = model?.trim()?.ifBlank { preset[1] } ?: preset[1],
            endpoint = (endpoint?.trim()?.ifBlank { preset[2] } ?: preset[2]).trimEnd('/'),
        )
    }

    /** True when the provider needs an API key. */
    fun needsKey(provider: String): Boolean = PROVIDERS[provider]?.get(3) == "true"

    fun ask(
        context: Context,
        text: String,
        history: List<ChatMessage> = emptyList(),
        onResult: (Result) -> Unit,
    ) {
        val prefs = Prefs(context.applicationContext)
        val config = normalize(prefs.aiProvider, prefs.aiModel, prefs.aiEndpoint)
        val key = SecureStore.load(context.applicationContext)
        val main = Handler(Looper.getMainLooper())

        if (needsKey(config.provider) && key.isNullOrBlank()) {
            main.post { onResult(Result(false, code = "no_key", error = "Add an API key in Settings.")) }
            return
        }

        Thread {
            val result = runCatching { request(config, key, text, history) }
                .getOrElse { error ->
                    CrashLogger.logError("ai request failed", error)
                    Result(false, code = "network", error = "No connection to the provider.")
                }
            main.post { onResult(result) }
        }.apply { isDaemon = true }.start()
    }

    private fun request(
        config: Config,
        key: String?,
        text: String,
        history: List<ChatMessage>,
    ): Result {
        val cleanHistory = history.takeLast(8)
        val (url, body) = if (config.provider == "gemini") {
            val contents = JSONArray()
            for (message in cleanHistory) {
                if (message.role !in listOf("user", "assistant")) continue
                contents.put(
                    JSONObject().apply {
                        put("role", if (message.role == "assistant") "model" else "user")
                        put("parts", JSONArray().put(JSONObject().put("text", message.text.take(4000))))
                    }
                )
            }
            contents.put(
                JSONObject().apply {
                    put("role", "user")
                    put("parts", JSONArray().put(JSONObject().put("text", text.take(4000))))
                }
            )
            val payload = JSONObject().apply {
                put("systemInstruction", JSONObject().put("parts", JSONArray().put(JSONObject().put("text", SYSTEM_PROMPT))))
                put("contents", contents)
                put("generationConfig", JSONObject().put("temperature", 0.6).put("maxOutputTokens", 512))
            }
            Pair(
                "${config.endpoint}/models/${config.model}:generateContent?key=${key.orEmpty()}",
                payload,
            )
        } else {
            val messages = JSONArray().put(JSONObject().put("role", "system").put("content", SYSTEM_PROMPT))
            for (message in cleanHistory) {
                if (message.role !in listOf("user", "assistant")) continue
                messages.put(JSONObject().put("role", message.role).put("content", message.text.take(4000)))
            }
            messages.put(JSONObject().put("role", "user").put("content", text.take(4000)))
            val payload = JSONObject().apply {
                put("model", config.model)
                put("messages", messages)
                put("temperature", 0.6)
                put("max_tokens", 512)
            }
            Pair("${config.endpoint}/chat/completions", payload)
        }

        val connection = URL(url).openConnection() as HttpURLConnection
        connection.requestMethod = "POST"
        connection.connectTimeout = 20_000
        connection.readTimeout = 30_000
        connection.doOutput = true
        connection.setRequestProperty("Content-Type", "application/json")
        if (config.provider != "ollama" && !key.isNullOrBlank()) {
            connection.setRequestProperty("Authorization", "Bearer $key")
        }
        connection.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }

        val status = connection.responseCode
        if (status !in 200..299) {
            connection.disconnect()
            val code = when (status) {
                401, 403 -> "auth"
                429 -> "rate_limit"
                404 -> "bad_model"
                in 500..599 -> "provider_error"
                else -> "http_error"
            }
            val error = when (code) {
                "rate_limit" -> "The provider rate limit is reached. Local commands still work."
                "auth" -> "The API key was refused. Check it in Settings."
                "bad_model" -> "The model name was not found. Check it in Settings."
                else -> "The provider answered with status $status."
            }
            return Result(false, code = code, error = error)
        }

        val raw = connection.inputStream.bufferedReader().readText()
        connection.disconnect()
        val json = JSONObject(raw)
        val answer = if (config.provider == "gemini") {
            val parts = json.optJSONArray("candidates")?.optJSONObject(0)
                ?.optJSONObject("content")?.optJSONArray("parts")
            buildString {
                if (parts != null) {
                    for (index in 0 until parts.length()) {
                        append(parts.optJSONObject(index)?.optString("text").orEmpty())
                    }
                }
            }
        } else {
            json.optJSONArray("choices")?.optJSONObject(0)
                ?.optJSONObject("message")?.optString("content").orEmpty()
        }.trim()

        if (answer.isBlank()) return Result(false, code = "bad_response", error = "The provider sent an empty answer.")
        return Result(true, text = answer)
    }
}

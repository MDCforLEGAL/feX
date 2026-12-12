package com.fex.assistant.core

import android.content.Context
import android.content.SharedPreferences
import android.os.Build

/**
 * Local settings. Everything stays on the device.
 * The GitHub token and pair token are stored in plain preferences of this app only.
 */
class Prefs(context: Context) {

    private val store: SharedPreferences =
        context.applicationContext.getSharedPreferences("fex", Context.MODE_PRIVATE)

    var host: String?
        get() = store.getString(KEY_HOST, null)
        set(value) = store.edit().putString(KEY_HOST, value).apply()

    var port: Int
        get() = store.getInt(KEY_PORT, Protocol.CONTROL_PORT)
        set(value) = store.edit().putInt(KEY_PORT, value).apply()

    var mac: String?
        get() = store.getString(KEY_MAC, null)
        set(value) = store.edit().putString(KEY_MAC, value?.uppercase()).apply()

    var token: String?
        get() = store.getString(KEY_TOKEN, null)
        set(value) = store.edit().putString(KEY_TOKEN, value).apply()

    var pcName: String?
        get() = store.getString(KEY_PC_NAME, null)
        set(value) = store.edit().putString(KEY_PC_NAME, value).apply()

    var wakeWord: Boolean
        get() = store.getBoolean(KEY_WAKE_WORD, false)
        set(value) = store.edit().putBoolean(KEY_WAKE_WORD, value).apply()

    var speakReplies: Boolean
        get() = store.getBoolean(KEY_TTS, true)
        set(value) = store.edit().putBoolean(KEY_TTS, value).apply()

    var startOnBoot: Boolean
        get() = store.getBoolean(KEY_BOOT, false)
        set(value) = store.edit().putBoolean(KEY_BOOT, value).apply()

    var autoReport: Boolean
        get() = store.getBoolean(KEY_AUTO_REPORT, false)
        set(value) = store.edit().putBoolean(KEY_AUTO_REPORT, value).apply()

    var githubRepo: String
        get() = store.getString(KEY_REPO, DEFAULT_REPO) ?: DEFAULT_REPO
        set(value) = store.edit().putString(KEY_REPO, value).apply()

    var githubToken: String?
        get() = store.getString(KEY_GH_TOKEN, null)
        set(value) = store.edit().putString(KEY_GH_TOKEN, value).apply()

    // --- BYOK AI (the key itself lives in SecureStore) -------------------
    var aiProvider: String
        get() = store.getString(KEY_AI_PROVIDER, "gemini") ?: "gemini"
        set(value) = store.edit().putString(KEY_AI_PROVIDER, value).apply()

    var aiModel: String
        get() = store.getString(KEY_AI_MODEL, "") ?: ""
        set(value) = store.edit().putString(KEY_AI_MODEL, value).apply()

    var aiEndpoint: String
        get() = store.getString(KEY_AI_ENDPOINT, "") ?: ""
        set(value) = store.edit().putString(KEY_AI_ENDPOINT, value).apply()

    var aiEnabled: Boolean
        get() = store.getBoolean(KEY_AI_ENABLED, false)
        set(value) = store.edit().putBoolean(KEY_AI_ENABLED, value).apply()

    var aiLanguage: String
        get() = store.getString(KEY_AI_LANGUAGE, "en") ?: "en"
        set(value) = store.edit().putString(KEY_AI_LANGUAGE, value).apply()

    // --- Voice ---------------------------------------------------------
    var offloadVoice: Boolean
        get() = store.getBoolean(KEY_OFFLOAD_VOICE, true)
        set(value) = store.edit().putBoolean(KEY_OFFLOAD_VOICE, value).apply()

    var voiceLanguage: String
        get() = store.getString(KEY_VOICE_LANG, "en") ?: "en"
        set(value) = store.edit().putString(KEY_VOICE_LANG, value).apply()

    val deviceName: String
        get() = "${Build.MANUFACTURER} ${Build.MODEL}".trim()

    companion object {
        const val DEFAULT_REPO = "MDCforLEGAL/feX"
        private const val KEY_HOST = "host"
        private const val KEY_PORT = "port"
        private const val KEY_MAC = "mac"
        private const val KEY_TOKEN = "token"
        private const val KEY_PC_NAME = "pc_name"
        private const val KEY_WAKE_WORD = "wake_word"
        private const val KEY_TTS = "tts"
        private const val KEY_BOOT = "boot_start"
        private const val KEY_AUTO_REPORT = "auto_report"
        private const val KEY_REPO = "github_repo"
        private const val KEY_GH_TOKEN = "github_token"
        private const val KEY_AI_PROVIDER = "ai_provider"
        private const val KEY_AI_MODEL = "ai_model"
        private const val KEY_AI_ENDPOINT = "ai_endpoint"
        private const val KEY_AI_ENABLED = "ai_enabled"
        private const val KEY_AI_LANGUAGE = "ai_language"
        private const val KEY_OFFLOAD_VOICE = "offload_voice"
        private const val KEY_VOICE_LANG = "voice_language"
    }
}

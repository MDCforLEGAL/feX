package com.fex.assistant.voice

import android.content.Context
import java.io.File
import java.security.MessageDigest

/**
 * Local cache of rendered speech clips.
 * Common phrases are stored once, then played from disk with no delay.
 */
object VoiceCache {

    val COMMON_PHRASES = listOf(
        "Yes.",
        "Done.",
        "Listening.",
        "I am here.",
        "One moment.",
        "Good morning.",
        "Good evening.",
        "The PC is on.",
        "That is not available right now.",
    )

    fun dir(context: Context): File {
        val dir = File(context.cacheDir, "tts")
        if (!dir.exists()) dir.mkdirs()
        return dir
    }

    fun pathFor(context: Context, text: String): File {
        val digest = MessageDigest.getInstance("SHA-1").digest(text.toByteArray(Charsets.UTF_8))
        val name = digest.joinToString("") { "%02x".format(it) } + ".wav"
        return File(dir(context), name)
    }

    fun find(context: Context, text: String): File? =
        pathFor(context, text).takeIf { it.exists() && it.length() > 44 }

    /** Save a clip. Returns null when the bytes are not usable audio. */
    fun store(context: Context, text: String, bytes: ByteArray): File? {
        if (bytes.size < 44) return null
        if (String(bytes, 0, 4, Charsets.US_ASCII) != "RIFF") return null
        val file = pathFor(context, text)
        return runCatching {
            file.writeBytes(bytes)
            file
        }.getOrNull()
    }

    fun isPhrase(text: String): Boolean =
        COMMON_PHRASES.any { it.equals(text.trim(), ignoreCase = true) }

    fun count(context: Context): Int = dir(context).listFiles { file -> file.extension == "wav" }?.size ?: 0

    fun clear(context: Context): Int {
        val files = dir(context).listFiles { file -> file.extension == "wav" } ?: return 0
        var removed = 0
        for (file in files) if (file.delete()) removed += 1
        return removed
    }
}

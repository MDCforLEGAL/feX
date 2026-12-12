package com.fex.assistant.voice

import android.content.Context
import android.os.Build
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import com.fex.assistant.core.CrashLogger
import java.util.Locale

/**
 * Local-first speech output.
 * Uses the on-device Android TTS engine. No network is needed when a local
 * voice is installed; the system may fall back to its own online voice.
 */
class Tts(context: Context) {

    @Volatile
    var ready: Boolean = false
        private set

    private var engine: TextToSpeech? = null
    private var onReady: (() -> Unit)? = null

    init {
        engine = TextToSpeech(context.applicationContext) { status ->
            if (status == TextToSpeech.SUCCESS) {
                engine?.language = Locale.getDefault()
                engine?.setSpeechRate(1.0f)
                ready = true
                onReady?.invoke()
                onReady = null
            } else {
                CrashLogger.logError("text to speech engine failed to start", null)
            }
        }
        engine?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) = Unit
            override fun onDone(utteranceId: String?) = Unit
            @Deprecated("Deprecated in Java")
            override fun onError(utteranceId: String?) = Unit
        })
    }

    fun whenReady(action: () -> Unit) {
        if (ready) action() else onReady = action
    }

    /** Speak now. Barge-in: any current sentence stops first. */
    fun speak(text: String, interrupt: Boolean = true) {
        val clean = text.trim()
        if (clean.isEmpty()) return
        whenReady {
            val mode = if (interrupt) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                engine?.speak(clean, mode, null, "fex-${System.nanoTime()}")
            }
        }
    }

    fun stop() {
        runCatching { engine?.stop() }
    }

    fun shutdown() {
        runCatching { engine?.stop() }
        runCatching { engine?.shutdown() }
        engine = null
        ready = false
    }
}

package com.fex.assistant.voice

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import com.fex.assistant.core.CrashLogger

/**
 * Hands-free wake word ("hey feX") using the on-device recognition service.
 * Restarts itself after silence or errors so it keeps listening in the
 * foreground service. Battery friendly: pauses while the screen is off is left
 * to the system's own recognition policy.
 */
class WakeWord(
    private val context: Context,
    private val onWake: (String) -> Unit,
    private val onError: (String) -> Unit = {},
) {

    private val handler = Handler(Looper.getMainLooper())
    private var recognizer: SpeechRecognizer? = null
    private var active = false
    private var restarts = 0

    private val phrases = listOf("hey fex", "hey fex,", "hi fex", "okay fex", "wake up fex")

    private val listener = object : RecognitionListener {
        override fun onReadyForSpeech(params: Bundle?) = Unit
        override fun onBeginningOfSpeech() = Unit
        override fun onRmsChanged(rmsdB: Float) = Unit
        override fun onBufferReceived(buffer: ByteArray?) = Unit
        override fun onEndOfSpeech() = Unit

        override fun onError(error: Int) {
            if (!active) return
            when (error) {
                SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> {
                    onError("Microphone permission is missing.")
                    stop()
                }
                SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> restart(1200)
                else -> restart(900)
            }
        }

        override fun onResults(results: Bundle?) {
            check(results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION))
            restart(400)
        }

        override fun onPartialResults(partialResults: Bundle?) {
            check(partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION))
        }

        override fun onEvent(eventType: Int, params: Bundle?) = Unit
    }

    private fun check(candidates: ArrayList<String>?) {
        val text = candidates?.joinToString(" ")?.lowercase() ?: return
        if (phrases.none { text.contains(it) } && !text.trim().startsWith("fex")) return
        onWake(candidates.firstOrNull() ?: "hey fex")
        restarts = 0
    }

    fun start() {
        if (active) return
        handler.post {
            if (!SpeechRecognizer.isRecognitionAvailable(context)) {
                onError("This phone has no speech recognition service.")
                return@post
            }
            active = true
            listen()
        }
    }

    private fun listen() {
        if (!active) return
        runCatching {
            if (recognizer == null) {
                recognizer = SpeechRecognizer.createSpeechRecognizer(context).also {
                    it.setRecognitionListener(listener)
                }
            }
            recognizer?.startListening(intent())
        }.onFailure {
            CrashLogger.logError("wake word start failed", it)
            restart(1500)
        }
    }

    private fun restart(delayMs: Long) {
        if (!active) return
        restarts += 1
        val backoff = if (restarts > 4) 2500L else delayMs
        handler.postDelayed({
            runCatching { recognizer?.cancel() }
            listen()
        }, backoff)
    }

    private fun intent(): Intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
        putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
        putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3)
        putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, context.packageName)
        putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1500L)
        putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 1500L)
    }

    fun stop() {
        active = false
        handler.post {
            runCatching { recognizer?.stopListening() }
            runCatching { recognizer?.cancel() }
            runCatching { recognizer?.destroy() }
            recognizer = null
        }
    }

    val isActive: Boolean get() = active
}

package com.fex.assistant.voice

import android.content.Context
import android.media.AudioAttributes
import android.media.MediaPlayer
import com.fex.assistant.core.CrashLogger
import com.fex.assistant.core.FexClient
import com.fex.assistant.core.Prefs
import java.io.File

/**
 * Chooses where a sentence is spoken.
 *
 * 1. A cached clip for a common phrase plays at once.
 * 2. With the PC reachable and offloading on, the PC voice-cloning engine
 *    renders the audio and it streams back over the LAN.
 * 3. Otherwise the on-device voice speaks, so answers never fail.
 */
class VoiceRouter(private val context: Context, private val localEngine: Tts) {

    private val prefs = Prefs(context)
    private var player: MediaPlayer? = null
    private var prefetching = false

    fun speak(text: String, onDone: (() -> Unit)? = null) {
        val clean = text.trim()
        if (clean.isEmpty()) return
        if (!prefs.speakReplies) {
            onDone?.invoke()
            return
        }
        localEngine.stop()

        val cached = VoiceCache.find(context, clean)
        if (cached != null) {
            play(cached, onDone)
            return
        }

        if (canOffload()) {
            FexClient.requestSpeech(clean) { file ->
                if (file != null) play(file, onDone) else speakLocally(clean, onDone)
            }
        } else {
            speakLocally(clean, onDone)
        }
    }

    /** Speak a short system confirmation from the on-device voice only. */
    fun announceLocal(text: String) {
        val cached = VoiceCache.find(context, text)
        if (cached != null) play(cached, null) else speakLocally(text, null)
    }

    private fun canOffload(): Boolean =
        prefs.offloadVoice && FexClient.state == FexClient.State.CONNECTED && FexClient.pcVoiceReady

    private fun speakLocally(text: String, onDone: (() -> Unit)?) {
        if (!prefs.speakReplies) {
            onDone?.invoke()
            return
        }
        localEngine.speak(text)
        onDone?.invoke()
    }

    private fun play(file: File, onDone: (() -> Unit)?) {
        stop()
        runCatching {
            val media = MediaPlayer()
            media.setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
            )
            media.setDataSource(file.absolutePath)
            media.setOnCompletionListener {
                it.release()
                if (player === it) player = null
                onDone?.invoke()
            }
            media.setOnErrorListener { failed, _, _ ->
                failed.release()
                if (player === failed) player = null
                onDone?.invoke()
                true
            }
            media.prepare()
            media.start()
            player = media
        }.onFailure {
            CrashLogger.logError("audio playback failed", it)
            speakLocally("", onDone)
        }
    }

    /**
     * Render the common phrases on the PC in the background so greetings and
     * confirmations are instant later. Runs once per connection.
     */
    fun prefetchCommonPhrases() {
        if (prefetching || !canOffload()) return
        prefetching = true
        Thread {
            try {
                for (phrase in VoiceCache.COMMON_PHRASES) {
                    if (VoiceCache.find(context, phrase) != null) continue
                    val done = java.util.concurrent.CountDownLatch(1)
                    FexClient.requestSpeech(phrase, timeoutMs = 15000) { done.countDown() }
                    done.await(20, java.util.concurrent.TimeUnit.SECONDS)
                }
            } catch (error: Exception) {
                CrashLogger.logError("phrase prefetch failed", error)
            } finally {
                prefetching = false
            }
        }.apply { isDaemon = true }.start()
    }

    fun stop() {
        runCatching {
            player?.let {
                if (it.isPlaying) it.stop()
                it.release()
            }
        }
        player = null
        localEngine.stop()
    }

    fun shutdown() {
        stop()
        localEngine.shutdown()
    }
}

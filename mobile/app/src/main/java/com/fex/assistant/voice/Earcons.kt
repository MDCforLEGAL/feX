package com.fex.assistant.voice

import android.content.Context
import android.media.AudioAttributes
import android.media.SoundPool
import com.fex.assistant.R

/**
 * Short, quiet UI cues. They mark state changes only, never act as alerts.
 * The WAV files live in res/raw and come from assets/sounds.
 */
class Earcons(context: Context) {

    private val pool = SoundPool.Builder()
        .setMaxStreams(2)
        .setAudioAttributes(
            AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
        )
        .build()

    private val listening = pool.load(context, R.raw.listening, 1)
    private val done = pool.load(context, R.raw.done, 1)
    private val error = pool.load(context, R.raw.error, 1)
    private val wake = pool.load(context, R.raw.wake, 1)

    fun playListening() = play(listening)
    fun playDone() = play(done)
    fun playError() = play(error)
    fun playWake() = play(wake)

    private fun play(id: Int) {
        runCatching { pool.play(id, 0.35f, 0.35f, 1, 0, 1.0f) }
    }

    fun release() {
        runCatching { pool.release() }
    }
}

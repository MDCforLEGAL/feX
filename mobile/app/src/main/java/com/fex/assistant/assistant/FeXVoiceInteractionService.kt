package com.fex.assistant.assistant

import android.service.voice.VoiceInteractionService
import com.fex.assistant.core.CrashLogger

/**
 * Entry point of the default-assistant role.
 * The system starts this service when feX holds ROLE_ASSISTANT, so hardware
 * assistant buttons and gestures open feX instead of the stock assistant.
 */
class FeXVoiceInteractionService : VoiceInteractionService() {

    override fun onReady() {
        super.onReady()
        CrashLogger.log("info", "voice interaction service ready", null)
    }

    override fun onCreate() {
        super.onCreate()
    }
}

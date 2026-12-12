package com.fex.assistant.service

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.fex.assistant.core.CrashLogger
import com.fex.assistant.core.Prefs

/** Starts feX after the phone boots, when the user turned the option on. */
class BootReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        if (action !in setOf(
                Intent.ACTION_BOOT_COMPLETED,
                Intent.ACTION_LOCKED_BOOT_COMPLETED,
                Intent.ACTION_MY_PACKAGE_REPLACED,
                "android.intent.action.QUICKBOOT_POWERON",
            )
        ) return

        if (!Prefs(context).startOnBoot) return
        runCatching { AgentService.start(context) }
            .onFailure { CrashLogger.logError("boot auto-start failed", it, mapOf("action" to action)) }
    }
}

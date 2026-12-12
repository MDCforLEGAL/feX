package com.fex.assistant

import android.app.Application
import com.fex.assistant.core.CrashLogger
import com.fex.assistant.core.FexClient
import com.fex.assistant.core.GitHubReporter
import com.fex.assistant.core.HistoryDb
import com.fex.assistant.core.Prefs

class FeXApp : Application() {

    override fun onCreate() {
        super.onCreate()
        CrashLogger.install(this)
        FexClient.init(this)
        HistoryDb.get(this)

        // Optional: send crash records to GitHub automatically when a token exists.
        CrashLogger.onCrash = { record ->
            val prefs = Prefs(this)
            if (prefs.autoReport) {
                GitHubReporter.submit(prefs.githubRepo, prefs.githubToken, record) { }
            }
        }
    }
}

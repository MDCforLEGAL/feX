package com.fex.assistant.service

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.IBinder
import com.fex.assistant.R
import com.fex.assistant.core.CrashLogger
import com.fex.assistant.core.FexClient
import com.fex.assistant.core.Prefs
import com.fex.assistant.ui.MainActivity
import com.fex.assistant.voice.Earcons
import com.fex.assistant.voice.Tts
import com.fex.assistant.voice.WakeWord

/**
 * Foreground service that keeps the LAN link and the wake word alive while the
 * app is in the background. Started by the app, the boot receiver, or the
 * default-assistant flow.
 */
class AgentService : Service(), FexClient.Listener {

    private lateinit var prefs: Prefs
    private lateinit var earcons: Earcons
    private lateinit var tts: Tts
    private var wakeWord: WakeWord? = null
    private var lastState: FexClient.State = FexClient.State.OFFLINE

    override fun onCreate() {
        super.onCreate()
        prefs = Prefs(this)
        earcons = Earcons(this)
        tts = Tts(this)
        createChannel()
        startForeground(NOTIFICATION_ID, notification(getString(R.string.status_searching)))
        FexClient.addListener(this)
        FexClient.connect()
        startWakeWordIfAllowed()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopSelf()
            return START_NOT_STICKY
        }
        FexClient.connect()
        startWakeWordIfAllowed()
        return START_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onDestroy() {
        FexClient.removeListener(this)
        wakeWord?.stop()
        wakeWord = null
        earcons.release()
        tts.shutdown()
        super.onDestroy()
    }

    /** Wake word needs the microphone permission; it is skipped without it. */
    private fun startWakeWordIfAllowed() {
        if (!prefs.wakeWord) return
        if (wakeWord?.isActive == true) return
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) return

        wakeWord = WakeWord(
            context = this,
            onWake = { phrase ->
                earcons.playWake()
                updateNotification("Heard \"$phrase\". Listening…")
                sendBroadcast(Intent(ACTION_WAKE).setPackage(packageName))
            },
            onError = { message ->
                CrashLogger.logError("wake word problem: $message", null)
                updateNotification(message)
            },
        ).also { it.start() }
    }

    override fun onStateChanged(state: FexClient.State, detail: String) {
        lastState = state
        updateNotification(detail)
        if (state == FexClient.State.NEEDS_PAIRING) earcons.playListening()
        if (state == FexClient.State.CONNECTED) earcons.playDone()
    }

    override fun onPcReply(text: String) {
        earcons.playDone()
        if (prefs.speakReplies) tts.speak(text)
    }

    private fun updateNotification(text: String) {
        val manager = getSystemService(NotificationManager::class.java)
        runCatching { manager?.notify(NOTIFICATION_ID, notification(text)) }
    }

    private fun notification(text: String): Notification {
        val open = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val builder = Notification.Builder(this, CHANNEL_ID)
            .setContentTitle(getString(R.string.notification_title))
            .setContentText(text)
            .setSmallIcon(R.drawable.ic_launcher)
            .setContentIntent(open)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
        if (lastState == FexClient.State.CONNECTED) {
            builder.setSubText(getString(R.string.status_connected))
        }
        return builder.build()
    }

    private fun createChannel() {
        val manager = getSystemService(NotificationManager::class.java) ?: return
        if (manager.getNotificationChannel(CHANNEL_ID) == null) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                getString(R.string.notification_channel),
                NotificationManager.IMPORTANCE_LOW,
            ).apply {
                description = "Keeps the feX link and wake word running."
                setShowBadge(false)
            }
            manager.createNotificationChannel(channel)
        }
    }

    companion object {
        const val CHANNEL_ID = "fex_agent"
        const val NOTIFICATION_ID = 41
        const val ACTION_START = "com.fex.assistant.action.START"
        const val ACTION_STOP = "com.fex.assistant.action.STOP"
        const val ACTION_WAKE = "com.fex.assistant.action.WAKE_WORD"

        fun start(context: Context) {
            val intent = Intent(context, AgentService::class.java).setAction(ACTION_START)
            runCatching { context.startForegroundService(intent) }
                .onFailure { CrashLogger.logError("could not start agent service", it) }
        }

        fun stop(context: Context) {
            context.startService(Intent(context, AgentService::class.java).setAction(ACTION_STOP))
        }
    }
}

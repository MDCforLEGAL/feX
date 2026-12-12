package com.fex.assistant.ui

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.view.inputmethod.EditorInfo
import android.widget.Button
import android.widget.EditText
import android.widget.ListView
import android.widget.TextView
import android.widget.Toast
import com.fex.assistant.R
import com.fex.assistant.core.CrashLogger
import com.fex.assistant.core.FexClient
import com.fex.assistant.core.HistoryDb
import com.fex.assistant.core.Prefs
import com.fex.assistant.core.SecureStore
import com.fex.assistant.service.AgentService
import com.fex.assistant.service.FeXAccessibilityService
import com.fex.assistant.voice.Earcons
import com.fex.assistant.voice.Tts
import com.fex.assistant.voice.VoiceRouter

/**
 * Voice and text chat in one screen.
 * Voice answers use the local TTS engine; text always works, even offline.
 */
class MainActivity : Activity(), FexClient.Listener {

    private lateinit var prefs: Prefs
    private lateinit var db: HistoryDb
    private lateinit var adapter: ChatAdapter
    private lateinit var voice: VoiceRouter
    private lateinit var earcons: Earcons

    private lateinit var statusText: TextView
    private lateinit var hintText: TextView
    private lateinit var input: EditText
    private lateinit var chatList: ListView

    private var recognizer: SpeechRecognizer? = null
    private var listening = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        prefs = Prefs(this)
        db = HistoryDb.get(this)
        voice = VoiceRouter(applicationContext, Tts(this))
        earcons = Earcons(this)
        adapter = ChatAdapter(this)

        statusText = findViewById(R.id.status_text)
        hintText = findViewById(R.id.hint_text)
        input = findViewById(R.id.input)
        chatList = findViewById(R.id.chat_list)
        chatList.adapter = adapter

        findViewById<Button>(R.id.btn_send).setOnClickListener { sendCurrentInput() }
        findViewById<Button>(R.id.btn_mic).setOnClickListener { startListening() }
        findViewById<Button>(R.id.btn_settings).setOnClickListener {
            startActivity(Intent(this, SettingsActivity::class.java))
        }
        findViewById<Button>(R.id.btn_wake).setOnClickListener { wakePc() }

        input.setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_SEND) {
                sendCurrentInput()
                true
            } else false
        }

        requestRuntimePermissions()
        loadHistory()
        updateStatus(FexClient.state, FexClient.detail)

        if (intent?.action == Intent.ACTION_ASSIST) {
            startListening()
        }
    }

    override fun onStart() {
        super.onStart()
        FexClient.addListener(this)
        if (!prefs.host.isNullOrBlank() || !prefs.token.isNullOrBlank()) FexClient.connect()
        if (prefs.wakeWord) AgentService.start(this)
        updateStatus(FexClient.state, FexClient.detail)
    }

    override fun onStop() {
        super.onStop()
        FexClient.removeListener(this)
        stopListening()
    }

    override fun onDestroy() {
        super.onDestroy()
        voice.shutdown()
        earcons.release()
        recognizer?.destroy()
        recognizer = null
    }

    override fun onNewIntent(intent: Intent?) {
        super.onNewIntent(intent)
        if (intent?.action == Intent.ACTION_ASSIST) startListening()
    }

    // --- actions ---------------------------------------------------------

    private fun sendCurrentInput() {
        val text = input.text.toString().trim()
        if (text.isEmpty()) return
        input.setText("")
        earcons.playDone()

        FexClient.sendChat(text, source = "text") { reply ->
            runOnUiThread {
                loadHistory()
                voice.speak(reply)
            }
        }
        loadHistory()
    }

    private fun wakePc() {
        hintText.text = "Sending a magic packet…"
        FexClient.wakePc { ok, message ->
            runOnUiThread {
                hintText.text = message
                if (!ok) earcons.playError()
                Toast.makeText(this, message, Toast.LENGTH_LONG).show()
            }
        }
    }

    private fun startListening() {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), REQUEST_MIC)
            return
        }
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            hintText.text = "This phone has no speech recognition service."
            return
        }
        if (listening) return
        listening = true
        earcons.playListening()
        hintText.text = "Listening…"
        voice.stop()

        if (recognizer == null) {
            recognizer = SpeechRecognizer.createSpeechRecognizer(this).also {
                it.setRecognitionListener(recognitionListener)
            }
        }
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false)
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
        }
        runCatching { recognizer?.startListening(intent) }
            .onFailure {
                CrashLogger.logError("speech recognition start failed", it)
                listening = false
                hintText.text = "Could not start the microphone."
            }
    }

    private fun stopListening() {
        listening = false
        runCatching { recognizer?.cancel() }
    }

    private val recognitionListener = object : RecognitionListener {
        override fun onReadyForSpeech(params: Bundle?) = Unit
        override fun onBeginningOfSpeech() = Unit
        override fun onRmsChanged(rmsdB: Float) = Unit
        override fun onBufferReceived(buffer: ByteArray?) = Unit
        override fun onEndOfSpeech() = Unit

        override fun onError(error: Int) {
            listening = false
            earcons.playError()
            hintText.text = when (error) {
                SpeechRecognizer.ERROR_NO_MATCH -> "I did not catch that."
                SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "No speech. Tap Speak and try again."
                SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT ->
                    "The phone's speech service is offline. Type the command instead."
                SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "Microphone permission is missing."
                else -> "Speech error ($error). Type the command instead."
            }
        }

        override fun onResults(results: Bundle?) {
            listening = false
            val text = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()
            if (text.isNullOrBlank()) {
                hintText.text = "I did not catch that."
                return
            }
            hintText.text = "Heard: \"$text\""
            FexClient.sendChat(text, source = "voice") { reply ->
                runOnUiThread {
                    loadHistory()
                    voice.speak(reply)
                }
            }
            loadHistory()
        }

        override fun onPartialResults(partialResults: Bundle?) = Unit
        override fun onEvent(eventType: Int, params: Bundle?) = Unit
    }

    // --- state -----------------------------------------------------------

    private fun loadHistory() {
        adapter.submit(db.recent(200))
        chatList.setSelection(adapter.count - 1)
    }

    private fun updateStatus(state: FexClient.State, detail: String) {
        val label = when (state) {
            FexClient.State.CONNECTED -> getString(R.string.status_connected)
            FexClient.State.NEEDS_PAIRING -> getString(R.string.status_needs_pairing)
            FexClient.State.SEARCHING -> getString(R.string.status_searching)
            FexClient.State.OFFLINE -> getString(R.string.status_offline)
        }
        statusText.text = if (detail.isBlank()) label else "$label · $detail"
        hintText.text = buildHint()
    }

    private fun buildHint(): String {
        val accessibility = if (FeXAccessibilityService.isRunning) "Accessibility on" else "Accessibility off"
        val paired = if (prefs.token.isNullOrBlank()) "not paired" else "paired"
        val ai = if (prefs.aiEnabled && SecureStore.has(this)) "AI on" else "AI off"
        return "$accessibility · $paired · $ai · type “help” for commands"
    }

    override fun onStateChanged(state: FexClient.State, detail: String) {
        runOnUiThread {
            updateStatus(state, detail)
            if (state == FexClient.State.CONNECTED) voice.prefetchCommonPhrases()
        }
    }

    override fun onHistoryChanged() {
        runOnUiThread { loadHistory() }
    }

    override fun onPcReply(text: String) {
        voice.speak(text)
    }

    // --- permissions -----------------------------------------------------

    private fun requestRuntimePermissions() {
        val wanted = mutableListOf<String>()
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            wanted.add(Manifest.permission.RECORD_AUDIO)
        }
        if (android.os.Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            wanted.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        if (wanted.isNotEmpty()) requestPermissions(wanted.toTypedArray(), REQUEST_MIC)
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQUEST_MIC) {
            val granted = permissions.indices.any {
                permissions[it] == Manifest.permission.RECORD_AUDIO && grantResults[it] == PackageManager.PERMISSION_GRANTED
            }
            if (granted && prefs.wakeWord) AgentService.start(this)
            runOnUiThread { hintText.text = buildHint() }
        }
    }

    companion object {
        private const val REQUEST_MIC = 101
    }
}

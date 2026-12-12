package com.fex.assistant.core

import android.content.Context
import android.os.Handler
import android.os.Looper
import com.fex.assistant.voice.VoiceCache
import org.json.JSONObject
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList

/**
 * Keeps the LAN link to the Windows agent alive and turns chat into history.
 * Runs its own threads; callbacks go to the main thread through the listeners.
 */
object FexClient {

    enum class State { OFFLINE, SEARCHING, NEEDS_PAIRING, CONNECTED }

    interface Listener {
        fun onStateChanged(state: State, detail: String) {}
        fun onHistoryChanged() {}
        fun onPcReply(text: String) {}
    }

    private lateinit var appContext: Context
    private val listeners = CopyOnWriteArrayList<Listener>()
    private var ws: WsClient? = null
    private var worker: Thread? = null

    @Volatile
    var state: State = State.OFFLINE
        private set

    @Volatile
    var detail: String = ""
        private set

    @Volatile
    private var wantConnection = false

    /** True when the PC reported a working voice engine. */
    @Volatile
    var pcVoiceReady: Boolean = false
        private set

    @Volatile
    var pcVoiceEngine: String = "system"
        private set

    private val pendingSpeech = ConcurrentHashMap<String, (File?) -> Unit>()
    private var aiPromptShown = false
    private val main = Handler(Looper.getMainLooper())

    private val prefs: Prefs get() = Prefs(appContext)
    private val db: HistoryDb get() = HistoryDb.get(appContext)

    fun init(context: Context) {
        appContext = context.applicationContext
    }

    fun addListener(listener: Listener) {
        if (!listeners.contains(listener)) listeners.add(listener)
    }

    fun removeListener(listener: Listener) {
        listeners.remove(listener)
    }

    fun connect() {
        if (!::appContext.isInitialized) return
        wantConnection = true
        if (ws?.isRunning == true || worker?.isAlive == true) return
        worker = Thread({ establish() }, "fex-connect").apply {
            isDaemon = true
            start()
        }
    }

    fun disconnect() {
        wantConnection = false
        ws?.close()
        ws = null
        postState(State.OFFLINE, "disconnected")
    }

    /** Wake the PC with a magic packet, then try to connect. */
    fun wakePc(onResult: (Boolean, String) -> Unit) {
        val mac = prefs.mac
        if (mac.isNullOrBlank()) {
            onResult(false, "No PC MAC saved yet. Add it in Settings.")
            return
        }
        Thread {
            val result = Wol.wake(mac)
            result.fold(
                onSuccess = { targets ->
                    onResult(true, "Magic packet sent to $mac via ${targets.firstOrNull() ?: "LAN"}")
                    Thread.sleep(2000)
                    connect()
                },
                onFailure = { error ->
                    CrashLogger.logError("wake on lan failed", error)
                    onResult(false, error.message ?: "Could not send the magic packet.")
                },
            )
        }.apply { isDaemon = true }.start()
    }

    private fun establish() {
        postState(State.SEARCHING, "looking for your PC")
        var host = prefs.host
        if (host.isNullOrBlank()) {
            val found = Discovery.discover()
            if (found != null) {
                host = found.host
                prefs.host = found.host
                prefs.port = found.port
                if (found.mac != null) prefs.mac = found.mac
                if (found.name != null) prefs.pcName = found.name
            }
        }
        if (host.isNullOrBlank()) {
            postState(State.OFFLINE, "No PC found on this network")
            return
        }
        openSocket(host)
    }

    private fun openSocket(host: String) {
        val client = WsClient(host, prefs.port, Protocol.WS_PATH, object : WsClient.Listener {
            override fun onOpen() {
                val payload = JSONObject().apply {
                    put("device", prefs.deviceName)
                    put("appVersion", com.fex.assistant.BuildConfig.VERSION_NAME)
                }
                ws?.send(Protocol.envelope("hello", payload, prefs.token).toString())
                postState(State.SEARCHING, "handshaking with ${prefs.pcName ?: host}")
            }

            override fun onText(text: String) = handleFrame(text)

            override fun onClosed(reason: String) {
                ws = null
                postState(State.OFFLINE, "link closed: $reason")
                if (wantConnection) scheduleReconnect()
            }
        })
        ws = client
        client.connect()
    }

    private fun scheduleReconnect() {
        if (worker?.isAlive == true) return
        worker = Thread {
            Thread.sleep(4000)
            if (wantConnection && ws == null) {
                val host = prefs.host
                if (host.isNullOrBlank()) establish() else openSocket(host)
            }
        }.apply {
            isDaemon = true
            start()
        }
    }

    private fun handleFrame(text: String) {
        val message = runCatching { JSONObject(text) }.getOrNull() ?: return
        val type = message.optString("type")
        val payload = message.optJSONObject("payload") ?: JSONObject()
        when (type) {
            "hello.ok" -> {
                val paired = payload.optBoolean("paired", false)
                payload.optString("name").takeIf { it.isNotBlank() }?.let { prefs.pcName = it }
                payload.optString("mac").takeIf { it.isNotBlank() }?.let { prefs.mac = it }
                if (paired) {
                    postState(State.CONNECTED, "connected to ${prefs.pcName ?: "your PC"}")
                    syncHistory()
                } else {
                    postState(State.NEEDS_PAIRING, "Found ${prefs.pcName ?: "your PC"}. Enter the pair code.")
                }
            }
            "hello.err" -> {
                val reason = payload.optString("reason", "rejected")
                if (reason == "not_paired") postState(State.NEEDS_PAIRING, "Pair the phone in Settings.")
                else postState(State.NEEDS_PAIRING, reason)
            }
            "pair.ok" -> {
                val token = payload.optString("token")
                if (token.isNotBlank()) prefs.token = token
                postState(State.CONNECTED, "paired with ${prefs.pcName ?: "your PC"}")
                db.add("system", "Paired with ${prefs.pcName ?: "your PC"}.", Protocol.FROM_WINDOWS, "task")
                notifyHistory()
            }
            "pair.err" -> postState(State.NEEDS_PAIRING, "That code is not correct.")
            "chat.reply" -> {
                val reply = payload.optString("text")
                if (reply.isNotBlank()) {
                    db.add("assistant", reply, Protocol.FROM_WINDOWS, "task")
                    val fallback = payload.optString("fallback")
                    if (!aiPromptShown && fallback in setOf("no_key", "rate_limit", "auth", "bad_model")) {
                        aiPromptShown = true
                        val hint = when (fallback) {
                            "no_key" -> "Local commands answered. Add your own AI key in Settings for smart replies."
                            "rate_limit" -> "The AI provider rate limit is reached. Local commands will answer until it resets."
                            else -> "The AI key was refused. Check it in Settings. Local commands still work."
                        }
                        db.add("system", hint, Protocol.FROM_WINDOWS, "task")
                    }
                    notifyHistory()
                    notifyReply(reply)
                }
            }
            "task.result" -> {
                val ok = payload.optBoolean("ok", false)
                val action = payload.optString("action")
                if (action == "voice.tts" && !ok) {
                    val waiters = pendingSpeech.values.toList()
                    pendingSpeech.clear()
                    for (waiter in waiters) waiter(null)
                    return
                }
                if (action.isNotBlank() && !ok) {
                    val error = payload.optString("error", "unknown error")
                    db.add("assistant", "Task $action failed: $error", Protocol.FROM_WINDOWS, "task")
                    notifyHistory()
                    notifyReply("That task failed: $error")
                }
            }
            "voice.audio" -> {
                val id = payload.optString("id")
                val text = payload.optString("text")
                val waiter = pendingSpeech.remove(id)
                val audio = payload.optString("audio")
                var file: File? = null
                if (audio.isNotBlank() && text.isNotBlank()) {
                    val bytes = runCatching { android.util.Base64.decode(audio, android.util.Base64.DEFAULT) }.getOrNull()
                    if (bytes != null) file = VoiceCache.store(appContext, text, bytes)
                }
                waiter?.invoke(file)
            }
            "state" -> {
                val tts = payload.optJSONObject("tts")
                val ready = tts?.optJSONObject("ready")
                pcVoiceReady = ready?.optBoolean("ok", false) ?: false
                pcVoiceEngine = tts?.optString("engine") ?: "system"
            }
            "settings.ok" -> {
                val ai = payload.optJSONObject("ai")
                if (ai != null) {
                    prefs.aiProvider = ai.optString("provider", prefs.aiProvider)
                    prefs.aiModel = ai.optString("model", prefs.aiModel)
                    prefs.aiEndpoint = ai.optString("endpoint", prefs.aiEndpoint)
                    prefs.aiEnabled = ai.optBoolean("enabled", true)
                    db.add("system", "AI settings saved on the PC.", Protocol.FROM_WINDOWS, "task")
                    notifyHistory()
                }
            }
            "settings.push" -> {
                val ai = payload.optJSONObject("ai") ?: return
                prefs.aiProvider = ai.optString("provider", prefs.aiProvider)
                prefs.aiModel = ai.optString("model", prefs.aiModel)
                prefs.aiEndpoint = ai.optString("endpoint", prefs.aiEndpoint)
                ai.optString("key").takeIf { it.isNotBlank() }?.let { key ->
                    SecureStore.save(appContext, key)
                }
                prefs.aiEnabled = ai.optBoolean("enabled", true)
                db.add("system", "AI settings received from the PC.", Protocol.FROM_WINDOWS, "task")
                notifyHistory()
            }
            "history.page" -> {
                val array = payload.optJSONArray("messages") ?: return
                for (index in 0 until array.length()) {
                    val item = array.optJSONObject(index) ?: continue
                    db.insert(
                        ChatMessage(
                            item.optString("id"),
                            item.optString("role", "assistant"),
                            item.optString("text"),
                            item.optString("origin", Protocol.FROM_WINDOWS),
                            item.optString("source", "text"),
                            item.optLong("ts", System.currentTimeMillis()),
                        )
                    )
                }
                notifyHistory()
            }
        }
    }

    private fun syncHistory() {
        val newest = db.recent(1).lastOrNull()?.ts ?: 0L
        val payload = JSONObject().apply {
            put("since", newest)
            put("limit", 100)
        }
        send(Protocol.envelope("history.sync", payload, prefs.token))
    }

    fun pair(code: String, onResult: (Boolean, String) -> Unit) {
        if (ws == null) {
            connect()
            onResult(false, "Connecting. Try again in a moment.")
            return
        }
        val payload = JSONObject().apply {
            put("code", code.trim())
            put("device", prefs.deviceName)
        }
        send(Protocol.envelope("pair.request", payload, prefs.token))
        onResult(true, "Pair code sent.")
    }

    /** Send a chat line. Local phone actions run first. */
    fun sendChat(text: String, source: String = "text", onLocalReply: ((String) -> Unit)? = null) {
        val clean = text.trim()
        if (clean.isEmpty()) return
        db.add("user", clean, Protocol.FROM_MOBILE, source)
        notifyHistory()

        val local = LocalCommands.handle(clean)
        if (local != null) {
            db.add("assistant", local, Protocol.FROM_MOBILE, "task")
            notifyHistory()
            notifyReply(local)
            onLocalReply?.invoke(local)
            return
        }

        if (ws == null || state != State.CONNECTED) {
            val hasKey = SecureStore.has(appContext)
            if (prefs.aiEnabled && (hasKey || !AiClient.needsKey(prefs.aiProvider))) {
                val history = db.recent(8)
                AiClient.ask(appContext, clean, history) { result ->
                    val answer = if (result.ok) {
                        result.text
                    } else if (result.code == "rate_limit" || result.code == "auth") {
                        "${result.error} Local commands still work."
                    } else {
                        "The PC is offline and the AI provider did not answer. Local commands still work."
                    }
                    db.add("assistant", answer, Protocol.FROM_MOBILE, "task")
                    notifyHistory()
                    notifyReply(answer)
                    onLocalReply?.invoke(answer)
                }
                return
            }

            val hint = when {
                prefs.mac.isNullOrBlank() ->
                    "Your PC is not connected. Add its address or MAC in Settings, then try again."
                !hasKey ->
                    "Your PC is not connected. Use Wake PC, or add your own AI key in Settings for answers without the PC."
                else -> "Your PC is not connected. Use Wake PC, or start the feX agent on the PC."
            }
            db.add("system", hint, Protocol.FROM_MOBILE, "task")
            notifyHistory()
            onLocalReply?.invoke(hint)
            return
        }

        val payload = JSONObject().apply {
            put("text", clean)
            put("source", source)
        }
        send(Protocol.envelope("chat.send", payload, prefs.token))
    }

    /**
     * Ask the PC to render speech and return the cached WAV file.
     * The callback gets null on timeout, disconnect or engine error.
     */
    fun requestSpeech(text: String, timeoutMs: Long = 8000, onResult: (File?) -> Unit) {
        val client = ws
        if (client == null || state != State.CONNECTED) {
            onResult(null)
            return
        }
        val payload = JSONObject().apply { put("text", text) }
        val message = Protocol.envelope("voice.tts", payload, prefs.token)
        val id = message.optString("id")
        pendingSpeech[id] = onResult
        client.send(message.toString())
        main.postDelayed({
            pendingSpeech.remove(id)?.invoke(null)
        }, timeoutMs)
    }

    /** Send AI + voice settings to the PC after pairing. Returns false when offline. */
    fun pushAiSettings(includeKey: Boolean): Boolean {
        val client = ws ?: return false
        if (state != State.CONNECTED) return false
        val ai = JSONObject().apply {
            put("provider", prefs.aiProvider)
            put("model", prefs.aiModel)
            put("endpoint", prefs.aiEndpoint)
            put("language", prefs.aiLanguage)
            put("enabled", prefs.aiEnabled)
            if (includeKey) SecureStore.load(appContext)?.let { put("key", it) }
            put("tts", JSONObject().put("language", prefs.voiceLanguage))
        }
        client.send(Protocol.envelope("settings.push", JSONObject().put("ai", ai), prefs.token).toString())
        return true
    }

    fun runTask(action: String, args: JSONObject = JSONObject()) {
        if (ws == null || state != State.CONNECTED) return
        val payload = JSONObject().apply {
            put("action", action)
            put("args", args)
        }
        send(Protocol.envelope("task.run", payload, prefs.token))
    }

    private fun send(message: JSONObject) {
        ws?.send(message.toString())
    }

    private fun postState(next: State, message: String) {
        state = next
        detail = message
        for (listener in listeners) listener.onStateChanged(next, message)
    }

    private fun notifyHistory() {
        for (listener in listeners) listener.onHistoryChanged()
    }

    private fun notifyReply(text: String) {
        for (listener in listeners) listener.onPcReply(text)
    }
}

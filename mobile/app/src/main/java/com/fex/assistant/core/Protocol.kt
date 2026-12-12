package com.fex.assistant.core

import org.json.JSONObject
import java.util.UUID

/**
 * Wire format shared with the Windows agent.
 * Keep in sync with shared/protocol/feX-protocol.json.
 */
object Protocol {
    const val VERSION = 1
    const val DISCOVERY_PORT = 41234
    const val CONTROL_PORT = 47800
    const val WS_PATH = "/ws"
    const val WOL_PORT = 9
    const val WOL_FALLBACK_PORT = 7

    const val FROM_MOBILE = "mobile"
    const val FROM_WINDOWS = "windows"

    fun envelope(type: String, payload: JSONObject = JSONObject(), token: String? = null): JSONObject {
        val message = JSONObject()
        message.put("v", VERSION)
        message.put("id", UUID.randomUUID().toString())
        message.put("type", type)
        message.put("ts", System.currentTimeMillis())
        message.put("from", FROM_MOBILE)
        message.put("payload", payload)
        if (token != null) message.put("token", token)
        return message
    }

    const val ACTION_APP_LAUNCH = "app.launch"
    const val ACTION_URL_OPEN = "url.open"
    const val ACTION_LOCK = "system.lock"
    const val ACTION_SLEEP = "system.sleep"
    const val ACTION_SHUTDOWN = "system.shutdown"
    const val ACTION_RESTART = "system.restart"
    const val ACTION_VOLUME = "system.volume"
    const val ACTION_MEDIA = "media.playpause"
    const val ACTION_PROCESSES = "process.list"
    const val ACTION_POWER = "power.status"
}

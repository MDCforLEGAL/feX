package com.fex.assistant.core

import org.json.JSONObject
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.SocketTimeoutException

data class PcInfo(
    val host: String,
    val port: Int,
    val mac: String?,
    val name: String?,
    val paired: Boolean,
)

/** Finds a feX Windows agent on the local network with UDP broadcast. */
object Discovery {

    fun discover(timeoutMs: Long = 3000): PcInfo? {
        runCatching {
            DatagramSocket().use { socket ->
                socket.broadcast = true
                val request = """{"fex":"discover","v":${Protocol.VERSION}}""".toByteArray(Charsets.UTF_8)
                val packet = DatagramPacket(
                    request,
                    request.size,
                    InetAddress.getByName("255.255.255.255"),
                    Protocol.DISCOVERY_PORT,
                )
                runCatching { socket.send(packet) }
                socket.soTimeout = 500
                val deadline = System.currentTimeMillis() + timeoutMs
                val buffer = ByteArray(4096)
                while (System.currentTimeMillis() < deadline) {
                    val response = DatagramPacket(buffer, buffer.size)
                    try {
                        socket.receive(response)
                    } catch (_: SocketTimeoutException) {
                        continue
                    }
                    val text = String(buffer, 0, response.length, Charsets.UTF_8)
                    val json = runCatching { JSONObject(text) }.getOrNull() ?: continue
                    if (json.optString("fex") != "advertise") continue
                    val host = json.optString("host", response.address.hostAddress ?: return@use null)
                    return PcInfo(
                        host = host,
                        port = json.optInt("port", Protocol.CONTROL_PORT),
                        mac = json.optString("mac").ifBlank { null },
                        name = json.optString("name").ifBlank { null },
                        paired = json.optBoolean("paired", false),
                    )
                }
            }
        }
        return null
    }
}

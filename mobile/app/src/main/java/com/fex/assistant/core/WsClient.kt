package com.fex.assistant.core

import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.OutputStream
import java.net.InetSocketAddress
import java.net.Socket
import java.security.SecureRandom
import java.util.Base64

/**
 * Minimal RFC 6455 WebSocket client.
 * The app keeps no networking library, so this stays small and readable.
 */
class WsClient(
    private val host: String,
    private val port: Int,
    private val path: String = Protocol.WS_PATH,
    private val listener: Listener,
) {

    interface Listener {
        fun onOpen()
        fun onText(text: String)
        fun onClosed(reason: String)
    }

    @Volatile private var socket: Socket? = null
    @Volatile private var output: OutputStream? = null
    @Volatile private var running = false
    private var thread: Thread? = null
    private val writeLock = Any()
    private val random = SecureRandom()

    fun connect() {
        if (running) return
        running = true
        thread = Thread({ loop() }, "fex-ws").apply {
            isDaemon = true
            start()
        }
    }

    private fun loop() {
        try {
            val sock = Socket()
            sock.connect(InetSocketAddress(host, port), 6000)
            sock.soTimeout = 45_000
            socket = sock
            output = sock.getOutputStream()
            if (!handshake(sock)) {
                listener.onClosed("handshake rejected")
                return
            }
            listener.onOpen()
            readFrames(DataInputStream(sock.getInputStream()))
        } catch (error: Exception) {
            if (running) listener.onClosed(error.message ?: error.javaClass.simpleName)
        } finally {
            shutdownSocket()
        }
    }

    private fun handshake(sock: Socket): Boolean {
        val key = ByteArray(16).also { random.nextBytes(it) }
        val encoded = Base64.getEncoder().encodeToString(key)
        val request = buildString {
            append("GET $path HTTP/1.1\r\n")
            append("Host: $host:$port\r\n")
            append("Upgrade: websocket\r\n")
            append("Connection: Upgrade\r\n")
            append("Sec-WebSocket-Key: $encoded\r\n")
            append("Sec-WebSocket-Version: 13\r\n")
            append("\r\n")
        }
        sock.getOutputStream().apply {
            write(request.toByteArray(Charsets.UTF_8))
            flush()
        }
        val input = sock.getInputStream()
        val header = ByteArrayOutputStream()
        var tail = 0
        while (tail < 4) {
            val next = input.read()
            if (next < 0) return false
            header.write(next)
            tail = when {
                tail == 0 && next == '\r'.code -> 1
                tail == 1 && next == '\n'.code -> 2
                tail == 2 && next == '\r'.code -> 3
                tail == 3 && next == '\n'.code -> 4
                next == '\r'.code -> 1
                else -> 0
            }
            if (header.size() > 16_384) return false
        }
        val text = header.toString("UTF-8")
        return text.startsWith("HTTP/1.1 101") || text.startsWith("HTTP/1.0 101")
    }

    private fun readFrames(input: DataInputStream) {
        while (running) {
            val first = input.readUnsignedByte()
            val second = input.readUnsignedByte()
            val opcode = first and 0x0F
            val masked = second and 0x80 != 0
            var length = (second and 0x7F).toLong()
            if (length == 126L) length = input.readUnsignedShort().toLong()
            else if (length == 127L) length = input.readLong()
            if (length < 0 || length > 4L * 1024 * 1024) {
                listener.onClosed("frame too large")
                return
            }
            val mask = if (masked) ByteArray(4).also { input.readFully(it) } else null
            val payload = ByteArray(length.toInt())
            input.readFully(payload)
            if (mask != null) {
                for (index in payload.indices) {
                    payload[index] = (payload[index].toInt() xor mask[index % 4].toInt()).toByte()
                }
            }
            when (opcode) {
                0x1 -> listener.onText(String(payload, Charsets.UTF_8))
                0x8 -> {
                    listener.onClosed("closed by peer")
                    return
                }
                0x9 -> sendFrame(0xA, payload)
                0xA -> Unit
                else -> Unit
            }
        }
    }

    fun send(text: String) = sendFrame(0x1, text.toByteArray(Charsets.UTF_8))

    private fun sendFrame(opcode: Int, payload: ByteArray) {
        val out = output ?: return
        val mask = ByteArray(4).also { random.nextBytes(it) }
        val header = ByteArrayOutputStream()
        header.write(0x80 or opcode)
        when {
            payload.size < 126 -> header.write(0x80 or payload.size)
            payload.size <= 0xFFFF -> {
                header.write(0x80 or 126)
                header.write((payload.size shr 8) and 0xFF)
                header.write(payload.size and 0xFF)
            }
            else -> {
                header.write(0x80 or 127)
                for (shift in 7 downTo 0) {
                    header.write(((payload.size.toLong() shr (8 * shift)) and 0xFF).toInt())
                }
            }
        }
        header.write(mask)
        val masked = ByteArray(payload.size) { index ->
            (payload[index].toInt() xor mask[index % 4].toInt()).toByte()
        }
        try {
            synchronized(writeLock) {
                out.write(header.toByteArray())
                out.write(masked)
                out.flush()
            }
        } catch (error: Exception) {
            if (running) listener.onClosed(error.message ?: "send failed")
        }
    }

    private fun shutdownSocket() {
        running = false
        runCatching { socket?.close() }
        socket = null
        output = null
    }

    fun close() {
        running = false
        runCatching { sendFrame(0x8, ByteArray(0)) }
        shutdownSocket()
    }

    val isRunning: Boolean get() = running
}

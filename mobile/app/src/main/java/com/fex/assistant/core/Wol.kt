package com.fex.assistant.core

import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.NetworkInterface

/** Wake-on-LAN sender. Works over Wi-Fi on the same LAN. */
object Wol {

    fun normalizeMac(input: String): String? {
        val hex = input.replace(Regex("[^0-9a-fA-F]"), "")
        if (hex.length != 12) return null
        return hex.chunked(2).joinToString(":") { it.uppercase() }
    }

    /** 6 x 0xFF followed by the MAC 16 times: 102 bytes. */
    fun magicPacket(mac: String): ByteArray {
        val normalized = normalizeMac(mac) ?: throw IllegalArgumentException("invalid mac address")
        val macBytes = normalized.split(":").map { it.toInt(16).toByte() }
        val packet = ByteArray(102) { 0xFF.toByte() }
        for (repeat in 0 until 16) {
            for (index in 0 until 6) {
                packet[6 + repeat * 6 + index] = macBytes[index]
            }
        }
        return packet
    }

    fun localBroadcastAddresses(): List<String> {
        val result = linkedSetOf("255.255.255.255")
        runCatching {
            for (network in NetworkInterface.getNetworkInterfaces()) {
                if (!network.isUp || network.isLoopback) continue
                for (address in network.interfaceAddresses) {
                    val broadcast = address.broadcast ?: continue
                    result.add(broadcast.hostAddress ?: continue)
                }
            }
        }
        return result.toList()
    }

    /** Send the magic packet and return the addresses it went to. */
    fun wake(mac: String): Result<List<String>> = runCatching {
        val packet = magicPacket(mac)
        val targets = localBroadcastAddresses()
        DatagramSocket().use { socket ->
            socket.broadcast = true
            for (target in targets) {
                val address = InetAddress.getByName(target)
                for (port in intArrayOf(Protocol.WOL_PORT, Protocol.WOL_FALLBACK_PORT)) {
                    runCatching { socket.send(DatagramPacket(packet, packet.size, address, port)) }
                }
            }
        }
        targets
    }
}

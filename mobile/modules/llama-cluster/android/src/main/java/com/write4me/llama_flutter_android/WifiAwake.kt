package com.write4me.llama_flutter_android

import android.content.Context
import android.net.wifi.WifiManager
import android.os.Build
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress

/**
 * Keeps Wi-Fi quick while phones work together, also with the screen locked.
 *
 * Android's low-latency lock only counts while the screen is on. The older
 * high-performance lock also works with it off, but Android 14 treats it as the
 * low-latency one. What always works is traffic: a radio that has just sent
 * something stays awake, so [pinging] sends a byte every 20 ms.
 */
class WifiAwake(context: Context, tag: String) {
    private val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager

    @Suppress("DEPRECATION")
    private val locks = buildList {
        if (Build.VERSION.SDK_INT >= 29) add(WifiManager.WIFI_MODE_FULL_LOW_LATENCY)
        if (Build.VERSION.SDK_INT < 34) add(WifiManager.WIFI_MODE_FULL_HIGH_PERF)
    }.map { wifi.createWifiLock(it, tag).apply { setReferenceCounted(false) } }

    // With the screen off Android ignores "who is there?" messages from other phones otherwise.
    private val multicast = wifi.createMulticastLock(tag).apply { setReferenceCounted(false) }

    fun hold(findable: Boolean = false) {
        locks.forEach { it.acquire() }
        if (findable) multicast.acquire()
    }

    fun release() {
        locks.forEach { if (it.isHeld) it.release() }
        if (multicast.isHeld) multicast.release()
    }

    companion object {
        /** Runs [work] with the radio kept awake towards [hosts], calling [everySecond] meanwhile. */
        fun <T> pinging(hosts: List<String>, everySecond: () -> Unit = {}, work: () -> T): T {
            val thread = Thread({
                runCatching {
                    DatagramSocket().use { socket ->
                        val packets = hosts.map { DatagramPacket(ByteArray(1), 1, InetAddress.getByName(it), 9) }
                        var n = 0
                        while (!Thread.currentThread().isInterrupted) {
                            packets.forEach { runCatching { socket.send(it) } }
                            if (n++ % 50 == 0) everySecond()
                            Thread.sleep(20)
                        }
                    }
                }
            }, "wifi-awake").apply { isDaemon = true }
            thread.start()
            try {
                return work()
            } finally {
                thread.interrupt()
                thread.join() // [everySecond] may use what the caller frees next
            }
        }
    }
}

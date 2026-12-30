// Adapted from PrivateLM (github.com/orailnoor/cross-platform-llm-client,
// local_plugins/llama_flutter_android, commit 8a5f3b0), MIT License.
// See modules/llama-cluster/LICENSE-llama_flutter_android.
package com.write4me.llama_flutter_android

import java.io.File

/** JNI entry points for the phone cluster (llama.cpp's RPC backend). */
object ClusterNative {
    init {
        System.loadLibrary("llama_jni")
    }

    /**
     * This thread's next calls, here and in the plugin, are about copy [slot]
     * of a model. Each thread starts on slot 0.
     */
    external fun nativeUseSlot(slot: Int)

    /**
     * Sets the workers the next model load spreads its layers across. Each
     * worker gets a share of the offloaded layers by its weight (e.g. free
     * RAM); this phone keeps a share by [localWeight]. An empty list turns
     * cluster mode off. Every endpoint must already be reachable: llama.cpp
     * aborts the process if it can't connect.
     *
     * [bySpeed]: the load measures every device first and picks the split with
     * the least time per word that fits, which can leave a worker out. The
     * weights are then only the free memory in MB.
     */
    external fun nativeSetCluster(endpoints: Array<String>, weights: FloatArray, localWeight: Float, bySpeed: Boolean)

    /** Workers the last load left out, as replies are faster without them; one endpoint per line. */
    external fun nativeLeftOut(): String

    /**
     * Serves this phone's CPU to a coordinator. Blocks until
     * [nativeStopServing]; returns early, with why, if it couldn't start.
     */
    external fun nativeServe(libDir: String, endpoint: String, cacheDir: String, nThreads: Long): String?

    /** Makes [nativeServe] return, dropping the connected master. */
    external fun nativeStopServing()

    /** CPU threads the worker uses from its next step on (see [fastCoreCount]). */
    external fun nativeSetServeThreads(threads: Int)

    /** CPU threads the model loaded on this phone uses from its next step on. */
    external fun nativeSetModelThreads(threads: Int)

    /** "<buffer name>\t<MiB>" lines: where the last load put its weights. */
    external fun nativeLastLoadBuffers(): String

    /**
     * Round trip to a helper in ms, read from the connection already open to
     * it; negative when there is none. A helper serves one phone at a time, so
     * knocking on its port again while it holds our model can be refused.
     */
    external fun nativeHelperRttMs(endpoint: String): Double

    /** True when a helper holding part of the loaded model is gone. */
    external fun nativeHelperLost(): Boolean

    /** The last reply's tokens so far. */
    external fun nativeReplyTokens(): IntArray

    /** The next reply goes on after [said], from a copy whose helper left. */
    external fun nativeCarryOn(said: IntArray)

    /** The conversation in the format the loaded model's file asks for, or null when it's an unknown one. */
    external fun nativeFormatChat(roles: Array<String>, contents: Array<String>): String?

    /** Worker: the connected master's address, or null. */
    external fun nativeWorkerPeer(): String?

    /** Memory read speed in GB/s; ranks phones by how fast they generate. */
    external fun nativeMemBandwidth(threads: Int): Double

    /**
     * Fast cores this process may run on. A foreground service only gets
     * some of the cores (e.g. 4 little + 2 big on a Snapdragon 845), and
     * ggml threads wait for each other every step, so use one thread per
     * *available* fast core, never more. 8 threads on a Poco F1 worker ran
     * at 0.1 tok/s; 2 ran at 3 tok/s.
     */
    fun fastCoreCount(): Int {
        val allowed = File("/proc/self/status").readLines()
            .firstOrNull { it.startsWith("Cpus_allowed_list:") }
            ?.substringAfter(':')?.trim()
            ?.split(',')
            ?.flatMap { range ->
                val (a, b) = (range.split('-') + range).let { it[0] to it[1] }
                (a.trim().toInt()..b.trim().toInt()).toList()
            }
            ?: (0 until Runtime.getRuntime().availableProcessors()).toList()
        val maxFreq = allowed.associateWith { cpu ->
            File("/sys/devices/system/cpu/cpu$cpu/cpufreq/cpuinfo_max_freq")
                .takeIf { it.canRead() }?.readText()?.trim()?.toLongOrNull() ?: 0L
        }
        val top = maxFreq.values.maxOrNull() ?: 0L
        val fast = if (top > 0) maxFreq.count { it.value >= top * 0.8 } else allowed.size / 2
        return fast.coerceIn(2, 6)
    }
}

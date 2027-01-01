package expo.modules.llamacluster

import android.app.ActivityManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.net.Uri
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.provider.Settings
import android.util.Log
import android.view.WindowManager
import com.write4me.llama_flutter_android.ChatTemplateManager
import com.write4me.llama_flutter_android.ClusterNative
import com.write4me.llama_flutter_android.ClusterWorkerService
import com.write4me.llama_flutter_android.LlamaFlutterAndroidPlugin as Native
import com.write4me.llama_flutter_android.TemplateChatMessage
import com.write4me.llama_flutter_android.WifiAwake
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.net.Inet4Address
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.Socket
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Thingkin's on-device GGUF models and phone cluster, on PrivateLM's llama.cpp
 * engine. Runs a model on this phone (optionally spreading its layers over
 * worker phones on the same Wi-Fi), or serves this phone as a worker.
 *
 * Long native calls (load, generate) run on their own threads so stop() and
 * status calls stay responsive.
 */
class LlamaClusterModule : Module() {
    private val context: Context
        get() = requireNotNull(appContext.reactContext) { "React context is null" }

    private var nativeReady: Boolean? = null
    private var nativeError: String? = null

    /**
     * One copy of a model: slot 0 is this phone's own (alone, or shared with
     * helpers); each other slot is a whole copy held by a helper. They answer
     * at the same time.
     */
    private class Slot(val index: Int) {
        val generating = AtomicBoolean(false)
        @Volatile var path: String? = null
        @Volatile var thread: Thread? = null
        /** Addresses of the helpers the next load uses, and of the ones holding the loaded model. */
        @Volatile var clusterHosts = emptyList<String>()
        @Volatile var loadedHosts = emptyList<String>()
        /** This phone does little for a copy held by helpers alone, so it gets few threads. */
        @Volatile var remote = false

        /** Runs [work] with the engine's calls on this thread about this copy. */
        fun <T> use(work: () -> T): T {
            ClusterNative.nativeUseSlot(index)
            return work()
        }

        fun threads() = if (remote) minOf(2, ClusterNative.fastCoreCount()) else ClusterNative.fastCoreCount()

        fun free() {
            if (path == null) return
            use { Native.nativeStop() }
            thread?.join(5000)
            use { Native.nativeFreeModel() }
            path = null
        }
    }

    private val slots = List(SLOTS) { Slot(it) }
    private val loading = Any()
    private val wifi by lazy { WifiAwake(context, "Thingkin:ClusterMaster") }
    private val privateNet by lazy { PrivateNetwork(context) }

    /** Binding the worker with BIND_IMPORTANT gives it this app's priority (full speed while on screen). */
    private val workerPriority = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName?, service: IBinder?) {}
        override fun onServiceDisconnected(name: ComponentName?) {}
    }

    private fun ensureNative(): Boolean {
        nativeReady?.let { return it }
        return try {
            Native.nativeInitBackends(context.applicationInfo.nativeLibraryDir, false)
            nativeReady = true
            true
        } catch (t: Throwable) {
            Log.e(TAG, "Native engine failed to load", t)
            nativeError = t.message ?: t.javaClass.simpleName
            nativeReady = false
            false
        }
    }

    override fun definition() = ModuleDefinition {
        Name("LlamaCluster")
        Events("onToken", "onLoadProgress")

        OnCreate {
            runCatching {
                context.bindService(Intent(context, ClusterWorkerService::class.java), workerPriority, Context.BIND_IMPORTANT)
            }
        }
        OnDestroy {
            runCatching { privateNet.leave() }
            runCatching { context.unbindService(workerPriority) }
            wifi.release()
        }

        Function("isSupported") {
            // x86_64: emulators, whose test builds include the engine.
            Build.SUPPORTED_ABIS.any { it == "arm64-v8a" || it == "x86_64" } && ensureNative()
        }
        Function("nativeError") { nativeError }
        // A model whose helper has left can't answer any more: report it as not
        // loaded, so the next message loads it again with the helpers that are there.
        Function("loadedModel") { slot: Int ->
            slots[slot].run { path?.takeUnless { use { ClusterNative.nativeHelperLost() } } }
        }
        Function("localFreeRamMb") { ClusterWorkerService.availableRamMb(context).toDouble() }
        Function("totalRamMb") {
            val am = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
            val info = ActivityManager.MemoryInfo().also { am.getMemoryInfo(it) }
            (info.totalMem / (1024 * 1024)).toDouble()
        }
        Function("deviceName") { Build.MODEL }

        // ── Model ─────────────────────────────────────────────────────────

        /** [eyes]: the vision file of a model that can see pictures, or null. */
        AsyncFunction("loadModel") { slot: Int, path: String, contextSize: Int, eyes: String?, promise: Promise ->
            if (!ensureNative()) {
                promise.reject("ENGINE_UNAVAILABLE", "On-device engine didn't load: $nativeError", null)
                return@AsyncFunction
            }
            val copy = slots[slot]
            Thread({
                try {
                    synchronized(loading) {
                        copy.free()
                        val hosts = copy.clusterHosts
                        copy.use {
                            WifiAwake.pinging(hosts) {
                                Native.nativeLoadModel(path, copy.threads().toLong(), contextSize.toLong(), 0L) { p ->
                                    sendEvent("onLoadProgress", mapOf("slot" to slot, "progress" to p))
                                }
                            }
                            if (eyes != null) {
                                val problem = Native.nativeLoadMmproj(eyes, copy.threads().toLong())
                                if (problem != null) {
                                    Native.nativeFreeModel()
                                    throw IllegalStateException(problem)
                                }
                            }
                        }
                        copy.path = path
                        copy.loadedHosts = hosts
                    }
                    promise.resolve(null)
                } catch (t: Throwable) {
                    Log.e(TAG, "Load failed", t)
                    promise.reject("LOAD_FAILED", t.message ?: "Failed to load the model", t)
                }
            }, "llama-load").start()
        }

        AsyncFunction("unloadModel") { slot: Int, promise: Promise ->
            Thread({
                synchronized(loading) { slots[slot].free() }
                promise.resolve(null)
            }, "llama-unload").start()
        }

        /**
         * Streams a reply: each token arrives as an "onToken" event tagged with
         * [requestId]; the promise resolves when generation ends. [picture] is the
         * path of an image; its place in the messages is marked with <__media__>.
         */
        AsyncFunction("generate") { slot: Int, requestId: String, messages: List<Map<String, String>>, maxTokens: Int, temperature: Double, grammar: String?, picture: String?, promise: Promise ->
            val copy = slots[slot]
            val path = copy.path
            if (path == null) {
                promise.reject("NOT_LOADED", "No model is loaded", null)
                return@AsyncFunction
            }
            if (!copy.generating.compareAndSet(false, true)) {
                promise.reject("BUSY", "This copy of the model is already answering", null)
                return@AsyncFunction
            }
            copy.thread = Thread({
                try {
                    copy.use {
                        val chat = messages.map { TemplateChatMessage(it["role"] ?: "user", it["content"] ?: "") }
                        val prompt = ownFormat(path, chat) ?: ChatTemplateManager.formatMessages(chat, null, path)
                        // Each request is a fresh conversation (Thingkin resends history).
                        Native.nativeClearContext()
                        // Optional GBNF grammar: forces the reply into an exact format.
                        Native.nativeSetGrammar(grammar)
                        // Android takes cores away when the screen locks; more threads than cores is very slow.
                        // Each callback runs on a thread of its own, which has to say which copy it means.
                        WifiAwake.pinging(copy.loadedHosts, { copy.use { ClusterNative.nativeSetModelThreads(copy.threads()) } }) {
                            Native.nativeGenerate(
                                prompt, picture, maxTokens.toLong(), temperature,
                                0.9, 40L, 0.05, 1.0, 1.1, 0.0, 0.0, 64L, 0L, 5.0, 0.1, -1L, false
                            ) { token -> sendEvent("onToken", mapOf("id" to requestId, "text" to token)) }
                        }
                        promise.resolve(
                            mapOf("inputTokens" to 0, "outputTokens" to Native.nativeGetTokensUsed())
                        )
                    }
                } catch (t: Throwable) {
                    Log.e(TAG, "Generate failed", t)
                    promise.reject("GENERATE_FAILED", t.message ?: "Generation failed", t)
                } finally {
                    copy.generating.set(false)
                }
            }, "llama-generate-$slot").also { it.start() }
        }

        /** The last reply's tokens, to go on with it after its helper left. */
        Function("replySoFar") { slot: Int -> slots[slot].use { ClusterNative.nativeReplyTokens().toList() } }

        /** The next generate() on [slot], with the same messages, goes on after [said]. */
        Function("carryOn") { slot: Int, said: List<Int> ->
            slots[slot].run { if (!generating.get()) use { ClusterNative.nativeCarryOn(said.toIntArray()) } }
        }

        Function("stop") { slot: Int ->
            slots[slot].run { if (generating.get()) use { Native.nativeStop() } }
        }

        // ── Cluster: master ───────────────────────────────────────────────

        /** Discovers worker phones (Thingkin or PrivateLM) advertising on the local network. */
        AsyncFunction("discover") { timeoutMs: Int, promise: Promise ->
            Thread({
                try {
                    promise.resolve(discover(timeoutMs.toLong()))
                } catch (t: Throwable) {
                    promise.reject("DISCOVERY_FAILED", t.message, t)
                }
            }, "cluster-discover").start()
        }

        AsyncFunction("probe") { endpoint: String, promise: Promise ->
            Thread({ promise.resolve(probe(endpoint, 2000)) }, "cluster-probe").start()
        }

        /**
         * Workers the next loadModel() spreads layers across (empty list: this
         * phone only). llama.cpp aborts the app on an unreachable worker, so
         * every endpoint is checked first.
         */
        AsyncFunction("setCluster") { slot: Int, endpoints: List<String>, weights: List<Double>, localWeight: Double, bySpeed: Boolean, promise: Promise ->
            Thread({
                val unreachable = endpoints.filterNot { probe(it, 2000) }
                if (unreachable.isNotEmpty()) {
                    promise.reject("UNREACHABLE", "Can't reach ${unreachable.joinToString()}", null)
                    return@Thread
                }
                val copy = slots[slot]
                copy.use {
                    ClusterNative.nativeSetCluster(
                        endpoints.toTypedArray(),
                        FloatArray(endpoints.size) { weights.getOrNull(it)?.toFloat() ?: 1f },
                        localWeight.toFloat(),
                        bySpeed,
                    )
                }
                copy.clusterHosts = endpoints.map { it.substringBeforeLast(':') }
                copy.remote = endpoints.isNotEmpty() && localWeight <= 0
                if (slots.any { it.clusterHosts.isNotEmpty() }) wifi.hold() else wifi.release()
                promise.resolve(null)
            }, "cluster-set").start()
        }

        /** Endpoints of helpers the last load left out, because replies are faster without them. */
        Function("leftOut") { slot: Int -> slots[slot].use { ClusterNative.nativeLeftOut() }.lines().filter { it.isNotEmpty() } }

        /** Where the last load put the model: [{name, mb}]. */
        Function("lastLoadBuffers") { slot: Int ->
            slots[slot].use { ClusterNative.nativeLastLoadBuffers() }.lines().mapNotNull { line ->
                val name = line.substringBefore('\t', "").trim()
                val mb = line.substringAfter('\t', "").trim().toDoubleOrNull()
                if (name.isEmpty() || mb == null) null else mapOf("name" to name, "mb" to mb)
            }
        }

        AsyncFunction("memBandwidth") { promise: Promise ->
            Thread({ promise.resolve(ClusterNative.nativeMemBandwidth(ClusterNative.fastCoreCount())) }, "cluster-bench").start()
        }

        /**
         * Median round trip to each endpoint, in ms (null = unreachable). Every
         * token waits on one round trip per helper, so this predicts speed far
         * better than bandwidth does.
         */
        AsyncFunction("latency") { endpoints: List<String>, promise: Promise ->
            Thread({ promise.resolve(endpoints.map { heldRttMs(it) ?: PrivateNetwork.latencyMs(it, 5) }) }, "cluster-latency").start()
        }

        // ── Private network (Wi-Fi Direct, no router needed) ──────────────

        AsyncFunction("hostPrivateNetwork") { promise: Promise ->
            Thread({
                try {
                    promise.resolve(privateNet.host())
                } catch (t: Throwable) {
                    Log.e(TAG, "Host failed", t)
                    promise.reject("PRIVATE_NET", t.message ?: "Couldn't start the private network", t)
                }
            }, "private-net-host").start()
        }

        AsyncFunction("joinPrivateNetwork") { name: String, passphrase: String, hostIp: String?, promise: Promise ->
            Thread({
                try {
                    promise.resolve(privateNet.join(name, passphrase, hostIp, "Thingkin ${Build.MODEL}", ClusterWorkerService.workerId(context)))
                } catch (t: Throwable) {
                    Log.e(TAG, "Join failed", t)
                    promise.reject("PRIVATE_NET", t.message ?: "Couldn't join the private network", t)
                }
            }, "private-net-join").start()
        }

        AsyncFunction("startWifiPairing") { promise: Promise ->
            Thread({
                try {
                    promise.resolve(privateNet.startWifiPairing())
                } catch (t: Throwable) {
                    Log.e(TAG, "Pairing failed", t)
                    promise.reject("PAIRING", t.message ?: "Couldn't start pairing", t)
                }
            }, "wifi-pairing").start()
        }

        AsyncFunction("joinWifi") { host: String, token: String, promise: Promise ->
            Thread({
                try {
                    promise.resolve(privateNet.joinWifi(host, token, "Thingkin ${Build.MODEL}", ClusterWorkerService.workerId(context)))
                } catch (t: Throwable) {
                    promise.reject("PAIRING", t.message ?: "Couldn't join", t)
                }
            }, "wifi-join").start()
        }

        AsyncFunction("leavePrivateNetwork") { promise: Promise ->
            Thread({
                privateNet.leave()
                promise.resolve(null)
            }, "private-net-leave").start()
        }

        Function("privateNetworkStatus") { privateNet.status() }
        Function("privateNetworkPeers") { privateNet.peers() }

        // ── Cluster: worker ───────────────────────────────────────────────

        Function("startWorker") {
            ClusterWorkerService.start(context)
        }

        /** Keep helping with the screen locked, whenever this phone is charging. */
        Function("setOvernight") { on: Boolean ->
            val file = ClusterWorkerService.overnight(context)
            if (on) file.writeText("") else file.delete()
            // Tells Android whether to start the running worker again by itself.
            if (isWorkerRunning()) ClusterWorkerService.start(context)
        }

        Function("stopWorker") {
            ClusterWorkerService.helping(context).delete()
            if (isWorkerRunning()) {
                context.startService(Intent(context, ClusterWorkerService::class.java).setAction(ClusterWorkerService.ACTION_STOP))
            }
        }

        Function("workerStatus") {
            val status = ClusterWorkerService.readStatus(context)
            val alive = isWorkerRunning()
            val state = status.optString("state", "stopped").let { if (!alive && it != "error") "stopped" else it }
            mapOf(
                "state" to state,
                "error" to status.optString("error").takeIf { it.isNotEmpty() },
                "peer" to status.optString("peer").takeIf { alive && it.isNotEmpty() },
                "heldMb" to status.optLong("heldMb").toDouble(),
                "ramMb" to status.optLong("ramMb").toDouble(),
                "bandwidth" to status.optDouble("bandwidth", 0.0),
                "throttled" to (alive && status.optBoolean("throttled")),
                "port" to ClusterWorkerService.DEFAULT_PORT,
                "id" to ClusterWorkerService.workerId(context),
                "batteryUnrestricted" to isBatteryUnrestricted(),
                "overnight" to ClusterWorkerService.overnight(context).exists(),
                "charging" to ClusterWorkerService.isCharging(context),
            )
        }

        Function("wifiAddress") {
            NetworkInterface.getNetworkInterfaces()?.toList()
                ?.filter { it.isUp && !it.isLoopback && it.name.startsWith("wlan") }
                ?.flatMap { it.inetAddresses.toList() }
                ?.firstOrNull { it is Inet4Address }?.hostAddress
        }

        Function("requestBatteryUnrestricted") {
            if (!isBatteryUnrestricted()) {
                @Suppress("BatteryLife")
                val ask = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS)
                    .setData(Uri.parse("package:${context.packageName}"))
                // The version for Google Play may not ask itself: it opens the list, where the user picks Thingkin.
                val list = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
                val may = context.checkSelfPermission(android.Manifest.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS) == android.content.pm.PackageManager.PERMISSION_GRANTED
                runCatching { context.startActivity((if (may) ask else list).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            }
        }

        /** A worker runs at full speed only while the app is on screen. */
        Function("setKeepScreenOn") { on: Boolean ->
            val activity = appContext.currentActivity ?: return@Function
            activity.runOnUiThread {
                if (on) activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                else activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            }
        }
    }

    /**
     * The conversation in the format the model file asks for, for models whose
     * names ChatTemplateManager doesn't know; null to leave it to that one.
     */
    private fun ownFormat(path: String, chat: List<TemplateChatMessage>): String? {
        val name = path.substringAfterLast('/').lowercase()
        // Qwen3.5 would think out loud for minutes on a phone; an empty thought makes it answer.
        if ("qwen3.5" in name) return ownOf(chat)?.plus("<think>\n\n</think>\n\n")
        if (NAMED_FORMATS.any { it in name }) return null
        if ("apertus" in name) return apertus(chat)
        return ownOf(chat)
    }

    private fun ownOf(chat: List<TemplateChatMessage>): String? =
        ClusterNative.nativeFormatChat(chat.map { it.role }.toTypedArray(), chat.map { it.content }.toTypedArray())

    /** Apertus' own format, which llama.cpp's built-in list doesn't have. */
    private fun apertus(chat: List<TemplateChatMessage>) = buildString {
        append("<|system_start|>")
        append(chat.filter { it.role == "system" }.joinToString("\n\n") { it.content }.ifEmpty { "You are a helpful assistant." })
        append("<|system_end|><|developer_start|>Deliberation: disabled\nTool Capabilities: disabled<|developer_end|>")
        for (m in chat) when (m.role) {
            "user" -> append("<|user_start|>${m.content}<|user_end|>")
            "assistant" -> append("<|assistant_start|>${m.content}<|assistant_end|>")
        }
        append("<|assistant_start|>")
    }

    private fun isBatteryUnrestricted(): Boolean {
        val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        return power.isIgnoringBatteryOptimizations(context.packageName)
    }

    private fun isWorkerRunning(): Boolean {
        val am = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val name = context.packageName + ClusterWorkerService.PROCESS_SUFFIX
        return am.runningAppProcesses?.any { it.processName == name } == true
    }

    /** Round trip on the connection already open to a helper, or null if there is none. */
    private fun heldRttMs(endpoint: String): Double? =
        if (slots.all { it.path == null }) null else ClusterNative.nativeHelperRttMs(endpoint).takeIf { it >= 0 }

    private fun probe(endpoint: String, timeoutMs: Int): Boolean {
        // Already connected: a second connection would only wait in the helper's
        // queue, or be refused as if the helper were gone (Windows does that).
        if (heldRttMs(endpoint) != null) return true
        val host = endpoint.substringBeforeLast(':')
        val port = endpoint.substringAfterLast(':').toIntOrNull() ?: return false
        return try {
            Socket().use { it.connect(InetSocketAddress(host, port), timeoutMs) }
            true
        } catch (e: Exception) {
            false
        }
    }

    /** Browses for workers for [timeoutMs], then resolves each in turn. */
    private fun discover(timeoutMs: Long): List<Map<String, Any?>> {
        val nsd = context.getSystemService(Context.NSD_SERVICE) as NsdManager
        val seen = mutableMapOf<String, NsdServiceInfo>()
        val listener = object : NsdManager.DiscoveryListener {
            override fun onServiceFound(info: NsdServiceInfo) { synchronized(seen) { seen[info.serviceName] = info } }
            override fun onServiceLost(info: NsdServiceInfo) { synchronized(seen) { seen.remove(info.serviceName) } }
            override fun onDiscoveryStarted(serviceType: String) {}
            override fun onDiscoveryStopped(serviceType: String) {}
            override fun onStartDiscoveryFailed(serviceType: String, code: Int) { Log.e(TAG, "Discovery failed ($code)") }
            override fun onStopDiscoveryFailed(serviceType: String, code: Int) {}
        }
        // Without this lock Android ignores the answers while the screen is off.
        val multicast = (context.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager)
            .createMulticastLock("Thingkin:Discover").apply { acquire() }
        nsd.discoverServices(ClusterWorkerService.SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, listener)
        try {
            Thread.sleep(timeoutMs)
        } finally {
            try { nsd.stopServiceDiscovery(listener) } catch (e: IllegalArgumentException) {}
            multicast.release()
        }
        val candidates = synchronized(seen) { seen.values.toList() }
        val myId = ClusterWorkerService.workerId(context)
        return candidates.mapNotNull { resolve(nsd, it) }.mapNotNull { info ->
            val attrs = info.attributes.mapValues { (_, v) -> v?.let { String(it) } }
            val host = info.host?.hostAddress ?: return@mapNotNull null
            if (attrs["id"] == myId) return@mapNotNull null // this phone's own worker
            mapOf(
                "name" to info.serviceName,
                "host" to host,
                "port" to info.port,
                "ramMb" to attrs["ram"]?.toDoubleOrNull(),
                "bandwidth" to attrs["bw"]?.toDoubleOrNull(),
                "model" to attrs["model"],
                "id" to attrs["id"],
                "version" to attrs["v"],
                "kind" to attrs["kind"],
            )
        }
    }

    @Suppress("DEPRECATION")
    private fun resolve(nsd: NsdManager, info: NsdServiceInfo): NsdServiceInfo? {
        val latch = CountDownLatch(1)
        var result: NsdServiceInfo? = null
        nsd.resolveService(info, object : NsdManager.ResolveListener {
            override fun onServiceResolved(resolved: NsdServiceInfo) { result = resolved; latch.countDown() }
            override fun onResolveFailed(failed: NsdServiceInfo, code: Int) { latch.countDown() }
        })
        latch.await(3, TimeUnit.SECONDS)
        return result
    }

    companion object {
        private const val TAG = "LlamaCluster"
        /** This phone's own copy of a model, and up to five held by helpers (kSlots in jni_wrapper.cpp). */
        private const val SLOTS = 6
        /** Families whose format ChatTemplateManager gets right. */
        private val NAMED_FORMATS = listOf("qwen", "llama-3", "llama3", "gemma", "deepseek-r1")
    }
}

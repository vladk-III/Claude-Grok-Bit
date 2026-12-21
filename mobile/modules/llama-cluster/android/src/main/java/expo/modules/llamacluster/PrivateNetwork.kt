package expo.modules.llamacluster

import android.annotation.SuppressLint
import android.content.Context
import android.net.wifi.p2p.WifiP2pConfig
import android.net.wifi.p2p.WifiP2pGroup
import android.net.wifi.p2p.WifiP2pInfo
import android.net.wifi.p2p.WifiP2pManager
import android.os.Build
import android.os.Looper
import android.util.Log
import com.write4me.llama_flutter_android.ClusterWorkerService
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.Inet4Address
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.security.SecureRandom
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * A private Wi-Fi network for the phone cluster, so no router is needed.
 *
 * The phone that runs the model ("host") creates a Wi-Fi Direct group: it
 * becomes a small access point (5 GHz when the phone allows it) with a random
 * name and password. Helper phones join it with those details (from a QR code
 * or a typed code), then report themselves to the host over a tiny TCP
 * "hello" so it learns their address. llama.cpp's RPC traffic then runs over
 * this network exactly as over home Wi-Fi.
 *
 * Wi-Fi Direct runs alongside a normal Wi-Fi connection on most phones, so
 * phones keep their internet while in the cluster.
 */
class PrivateNetwork(private val context: Context) {
    enum class Role { OFF, HOST, HELPER }

    data class Peer(val ip: String, val port: Int, val name: String, val ramMb: Double, val id: String, val seenAt: Long)

    @Volatile var role = Role.OFF
        private set
    @Volatile private var networkName: String? = null
    @Volatile private var passphrase: String? = null
    @Volatile private var hostIp: String? = null
    @Volatile private var band: String? = null
    @Volatile private var lastHelloOk = 0L
    @Volatile private var lastError: String? = null

    /** Set while this (main) phone shows a pairing code for helpers on the same Wi-Fi. */
    @Volatile private var pairToken: String? = null
    /** Set while this phone helps a main phone it paired with over the same Wi-Fi. */
    @Volatile private var helloToken: String? = null

    private val peers = ConcurrentHashMap<String, Peer>()
    private var server: ServerSocket? = null
    @Volatile private var helloThread: Thread? = null

    private val manager: WifiP2pManager? by lazy {
        context.applicationContext.getSystemService(Context.WIFI_P2P_SERVICE) as WifiP2pManager?
    }
    private var channel: WifiP2pManager.Channel? = null

    private fun p2p(): Pair<WifiP2pManager, WifiP2pManager.Channel> {
        val m = manager ?: throw IllegalStateException("This phone doesn't support Wi-Fi Direct.")
        val c = channel ?: m.initialize(context.applicationContext, Looper.getMainLooper(), null).also { channel = it }
        return m to c
    }

    // ── Host ────────────────────────────────────────────────────────────

    @SuppressLint("MissingPermission")
    fun host(): Map<String, Any?> {
        leave()
        val (m, c) = p2p()
        runCatching { await { m.removeGroup(c, it) } } // clear a stale group

        val code = randomString(LETTERS, 4)
        val name = "DIRECT-cb-Crewbit-$code"
        val pass = randomString(PASS_CHARS, 10)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            var created = false
            var failure: Exception? = null
            // 5 GHz is faster and quieter; fall back when the phone won't do it.
            for ((b, label) in listOf(WifiP2pConfig.GROUP_OWNER_BAND_5GHZ to "5 GHz", WifiP2pConfig.GROUP_OWNER_BAND_AUTO to "auto")) {
                val config = WifiP2pConfig.Builder()
                    .setNetworkName(name)
                    .setPassphrase(pass)
                    .setGroupOperatingBand(b)
                    .enablePersistentMode(false)
                    .build()
                try {
                    await { m.createGroup(c, config, it) }
                    band = label
                    created = true
                    break
                } catch (e: Exception) {
                    failure = e
                    Log.w(TAG, "createGroup ($label) failed: ${e.message}")
                }
            }
            if (!created) throw failure ?: IllegalStateException("Couldn't create the network.")
        } else {
            // Android 9: the system picks the name and password.
            await { m.createGroup(c, it) }
            band = "auto"
        }

        val group = awaitGroup(m, c) ?: throw IllegalStateException("The network didn't start. Is Wi-Fi turned on?")
        networkName = group.networkName
        passphrase = group.passphrase
        hostIp = p2pAddress() ?: DEFAULT_HOST_IP
        startHelloServer()
        role = Role.HOST
        lastError = null
        return status()
    }

    /**
     * Pairing over a shared Wi-Fi network: helpers scan a code with this
     * phone's address and a random token, then announce themselves.
     */
    fun startWifiPairing(): Map<String, Any?> {
        if (role != Role.OFF) leave()
        if (pairToken == null) {
            startHelloServer()
            pairToken = randomString(PASS_CHARS, 10)
        }
        lastError = null
        return status()
    }

    /**
     * Helpers announce themselves here. Accepted: addresses on the private
     * network, or anyone who scanned the current Wi-Fi pairing code.
     */
    private fun startHelloServer() {
        val s = ServerSocket()
        s.reuseAddress = true
        s.bind(InetSocketAddress(HELLO_PORT))
        server = s
        Thread({
            while (!s.isClosed) {
                val sock = try { s.accept() } catch (e: Exception) { break }
                Thread({ handleHello(sock) }, "cluster-hello-conn").start()
            }
        }, "cluster-hello").start()
    }

    private fun handleHello(sock: Socket) {
        sock.use {
            try {
                val ip = (it.inetAddress as? Inet4Address)?.hostAddress ?: return
                it.soTimeout = 3000
                val line = BufferedReader(InputStreamReader(it.getInputStream())).readLine() ?: return
                val j = JSONObject(line)
                val onPrivateNet = role == Role.HOST && ip.startsWith((hostIp?.substringBeforeLast('.') ?: DEFAULT_SUBNET) + ".")
                val paired = pairToken?.let { t -> j.optString("token") == t } ?: false
                if (!onPrivateNet && !paired) return
                peers[ip] = Peer(
                    ip = ip,
                    port = j.optInt("port", ClusterWorkerService.DEFAULT_PORT),
                    name = j.optString("name", "Phone").take(60),
                    ramMb = j.optDouble("ramMb", 0.0),
                    id = j.optString("id").take(80),
                    seenAt = System.currentTimeMillis(),
                )
                it.getOutputStream().write("ok\n".toByteArray())
            } catch (e: Exception) {
                Log.w(TAG, "Bad hello: ${e.message}")
            }
        }
    }

    /** Helpers heard from in the last 20 seconds. */
    fun peers(): List<Map<String, Any?>> {
        val cutoff = System.currentTimeMillis() - 20_000
        peers.values.removeIf { it.seenAt < cutoff }
        return peers.values.sortedBy { it.ip }.map {
            mapOf("host" to it.ip, "port" to it.port, "name" to it.name, "ramMb" to it.ramMb, "id" to it.id)
        }
    }

    // ── Helper ──────────────────────────────────────────────────────────

    @SuppressLint("MissingPermission")
    fun join(name: String, pass: String, host: String?, workerName: String, workerId: String): Map<String, Any?> {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            throw IllegalStateException("Joining a private network needs Android 10 or later. Use the same Wi-Fi instead.")
        }
        leave()
        val (m, c) = p2p()
        runCatching { await { m.removeGroup(c, it) } }
        val config = WifiP2pConfig.Builder()
            .setNetworkName(name)
            .setPassphrase(pass)
            .enablePersistentMode(false)
            .build()
        await { m.connect(c, config, it) }

        // Wait for the group to form (the phone scans for the network first).
        var joined: WifiP2pInfo? = null
        val deadline = System.currentTimeMillis() + 30_000
        while (joined == null && System.currentTimeMillis() < deadline) {
            val info = awaitConnectionInfo(m, c)
            if (info != null && info.groupFormed && !info.isGroupOwner) joined = info else Thread.sleep(1000)
        }
        if (joined == null) {
            runCatching { await { m.removeGroup(c, it) } }
            throw IllegalStateException("Couldn't join. Keep the phones close, check Wi-Fi is on, and try the code again.")
        }
        networkName = name
        hostIp = joined.groupOwnerAddress?.hostAddress ?: host ?: DEFAULT_HOST_IP
        role = Role.HELPER
        lastError = null
        startHello(workerName, workerId)
        return status()
    }

    /** Helps a main phone on the same Wi-Fi, from its scanned pairing code. */
    fun joinWifi(host: String, token: String, workerName: String, workerId: String): Map<String, Any?> {
        leave()
        hostIp = host
        helloToken = token
        role = Role.HELPER
        lastError = null
        startHello(workerName, workerId)
        return status()
    }

    /** Tells the host about this phone's worker every few seconds, so it shows up (and stays) on its list. */
    private fun startHello(workerName: String, workerId: String) {
        val t = Thread({
            while (role == Role.HELPER && helloThread === Thread.currentThread()) {
                try {
                    Socket().use { s ->
                        s.connect(InetSocketAddress(hostIp, HELLO_PORT), 3000)
                        s.soTimeout = 3000
                        val hello = JSONObject()
                            .put("name", workerName)
                            .put("port", ClusterWorkerService.DEFAULT_PORT)
                            .put("ramMb", ClusterWorkerService.availableRamMb(context).toDouble())
                            .put("id", workerId)
                        helloToken?.let { hello.put("token", it) }
                        s.getOutputStream().write((hello.toString() + "\n").toByteArray())
                        val reply = BufferedReader(InputStreamReader(s.getInputStream())).readLine()
                        if (reply == "ok") lastHelloOk = System.currentTimeMillis()
                    }
                } catch (e: Exception) {
                    lastError = "Can't reach the main phone yet"
                }
                try { Thread.sleep(5000) } catch (e: InterruptedException) { break }
            }
        }, "cluster-hello-client")
        helloThread = t
        t.start()
    }

    // ── Both ────────────────────────────────────────────────────────────

    fun leave() {
        val wasOn = role != Role.OFF
        role = Role.OFF
        helloThread?.interrupt()
        helloThread = null
        runCatching { server?.close() }
        server = null
        peers.clear()
        networkName = null
        passphrase = null
        hostIp = null
        band = null
        lastHelloOk = 0
        pairToken = null
        val overWifi = helloToken != null
        helloToken = null
        if (wasOn && !overWifi) runCatching { manager?.let { m -> channel?.let { c -> await { m.removeGroup(c, it) } } } }
    }

    fun status(): Map<String, Any?> = mapOf(
        "role" to role.name.lowercase(),
        "networkName" to networkName,
        "passphrase" to if (role == Role.HOST) passphrase else null,
        // Short code a person can type instead of scanning: ABCD-password.
        "code" to if (role == Role.HOST) networkName?.takeIf { it.startsWith(NAME_PREFIX) }?.let { "${it.removePrefix(NAME_PREFIX)}-$passphrase" } else null,
        "hostIp" to hostIp,
        "pairToken" to pairToken,
        "myIp" to p2pAddress(),
        "band" to band,
        "connected" to when (role) {
            Role.HOST -> true
            Role.HELPER -> System.currentTimeMillis() - lastHelloOk < 12_000
            Role.OFF -> false
        },
        "error" to lastError,
        "supported" to (manager != null),
    )

    // ── Plumbing ────────────────────────────────────────────────────────

    private fun await(call: (WifiP2pManager.ActionListener) -> Unit) {
        val latch = CountDownLatch(1)
        var failure: Int? = null
        call(object : WifiP2pManager.ActionListener {
            override fun onSuccess() { latch.countDown() }
            override fun onFailure(reason: Int) { failure = reason; latch.countDown() }
        })
        if (!latch.await(15, TimeUnit.SECONDS)) throw IllegalStateException("Wi-Fi Direct didn't respond.")
        failure?.let { throw IllegalStateException(reasonText(it)) }
    }

    @SuppressLint("MissingPermission")
    private fun awaitGroup(m: WifiP2pManager, c: WifiP2pManager.Channel): WifiP2pGroup? {
        repeat(20) {
            val latch = CountDownLatch(1)
            var group: WifiP2pGroup? = null
            m.requestGroupInfo(c) { g -> group = g; latch.countDown() }
            latch.await(3, TimeUnit.SECONDS)
            val g = group
            if (g != null && g.isGroupOwner && g.passphrase != null) return g
            Thread.sleep(500)
        }
        return null
    }

    private fun awaitConnectionInfo(m: WifiP2pManager, c: WifiP2pManager.Channel): WifiP2pInfo? {
        val latch = CountDownLatch(1)
        var info: WifiP2pInfo? = null
        m.requestConnectionInfo(c) { i -> info = i; latch.countDown() }
        latch.await(3, TimeUnit.SECONDS)
        return info
    }

    private fun reasonText(reason: Int) = when (reason) {
        WifiP2pManager.P2P_UNSUPPORTED -> "This phone doesn't support Wi-Fi Direct."
        WifiP2pManager.BUSY -> "Wi-Fi is busy. Turn Wi-Fi on (you don't need to connect to a network) and try again."
        else -> "Wi-Fi Direct failed. Make sure Wi-Fi${if (Build.VERSION.SDK_INT < 33) " and Location are" else " is"} on, then try again."
    }

    companion object {
        private const val TAG = "CrewbitPrivateNet"
        const val HELLO_PORT = 50053
        const val NAME_PREFIX = "DIRECT-cb-Crewbit-"
        private const val DEFAULT_HOST_IP = "192.168.49.1"
        private const val DEFAULT_SUBNET = "192.168.49"
        private const val LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ"
        private const val PASS_CHARS = "abcdefghjkmnpqrstuvwxyz23456789"
        private val random = SecureRandom()

        private fun randomString(chars: String, n: Int) = (1..n).map { chars[random.nextInt(chars.length)] }.joinToString("")

        /** This phone's IPv4 address on a Wi-Fi Direct interface, if any. */
        fun p2pAddress(): String? = NetworkInterface.getNetworkInterfaces()?.toList()
            ?.filter { it.isUp && it.name.startsWith("p2p") }
            ?.flatMap { it.inetAddresses.toList() }
            ?.firstOrNull { it is Inet4Address }?.hostAddress

        /** Median time to open a TCP connection (≈ one network round trip), in ms; null when unreachable. */
        fun latencyMs(endpoint: String, samples: Int): Double? {
            val host = endpoint.substringBeforeLast(':')
            val port = endpoint.substringAfterLast(':').toIntOrNull() ?: return null
            val times = (1..samples).mapNotNull {
                try {
                    val t0 = System.nanoTime()
                    Socket().use { s -> s.tcpNoDelay = true; s.connect(InetSocketAddress(host, port), 1500) }
                    (System.nanoTime() - t0) / 1e6
                } catch (e: Exception) {
                    null
                }
            }.sorted()
            return if (times.isEmpty()) null else times[times.size / 2]
        }
    }
}

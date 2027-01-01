// Adapted from PrivateLM (github.com/orailnoor/cross-platform-llm-client,
// local_plugins/llama_flutter_android, commit 8a5f3b0), MIT License.
// See modules/llama-cluster/LICENSE-llama_flutter_android.
package com.write4me.llama_flutter_android

import android.app.ActivityManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.BatteryManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.os.Process
import android.os.SystemClock
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.io.File

/**
 * Runs this phone as a cluster worker: llama.cpp's RPC server over the CPU,
 * advertised on the local network for masters to find.
 *
 * Lives in its own process (":cluster"), so a failure in there doesn't take the
 * app along; stopping the worker ends the process. It reports its state to the
 * app through [statusFile] (JSON), and by whether the process is alive.
 *
 * Overnight mode ([overnight]) is for helping with the screen locked: Android
 * starts the worker again if it ends it or the phone restarts, and once
 * unplugged and idle the worker pauses until it's charging again, so it neither
 * drains the battery nor stays open to other networks during the day.
 */
class ClusterWorkerService : Service() {
    private var nsdManager: NsdManager? = null
    private var registration: NsdManager.RegistrationListener? = null
    private var wakeLock: PowerManager.WakeLock? = null
    private val wifi by lazy { WifiAwake(this, "Thingkin:ClusterWorker") }
    @Volatile private var running = false
    @Volatile private var paused = false
    /** When this phone was unplugged (or started unplugged); 0 while it's charging. */
    @Volatile private var unpluggedAt = 0L
    /** Signalled when the phone is plugged in. */
    private val power = Object()
    private val powerReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action == Intent.ACTION_POWER_CONNECTED) {
                // Now, while Android still keeps the phone awake for this message.
                acquireLocks()
                unpluggedAt = 0
                synchronized(power) { power.notifyAll() }
            } else {
                unpluggedAt = SystemClock.elapsedRealtime()
            }
        }
    }
    private var ramMb = 0L
    private var bandwidth = 0.0

    companion object {
        private const val TAG = "ClusterWorker"
        const val ACTION_STOP = "com.write4me.llama_flutter_android.STOP_CLUSTER_WORKER"
        const val EXTRA_PORT = "port"
        const val EXTRA_THREADS = "threads"
        const val DEFAULT_PORT = 50052
        // Same service type and protocol tag as PrivateLM, so Thingkin and
        // PrivateLM phones can work together in one cluster.
        const val SERVICE_TYPE = "_privatelm._tcp."
        const val PROCESS_SUFFIX = ":cluster"
        private const val CHANNEL_ID = "ClusterWorkerChannel"
        private const val NOTIFICATION_ID = 2
        /** Overnight mode: how long an unplugged phone may be idle before it pauses. */
        private const val PAUSE_AFTER_MS = 5 * 60_000L

        /** Exists while the user wants this phone to help. */
        fun helping(context: Context) = File(context.filesDir, "cluster_helping")
        /** Exists when it should keep helping with the screen locked, whenever it's charging. */
        fun overnight(context: Context) = File(context.filesDir, "cluster_overnight")

        fun start(context: Context) {
            helping(context).writeText("")
            val intent = Intent(context, ClusterWorkerService::class.java).putExtra(EXTRA_PORT, DEFAULT_PORT)
            try {
                ContextCompat.startForegroundService(context, intent)
            } catch (e: IllegalStateException) {
                Log.w(TAG, "Android didn't let the worker start", e)
            }
        }

        fun isCharging(context: Context): Boolean =
            (context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
                ?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0) != 0

        fun statusFile(context: Context) = File(context.filesDir, "cluster_worker_status.json")

        /**
         * This device's lasting worker ID, so a master can find it again when
         * its IP address changes (another Wi-Fi network, a hotspot, DHCP).
         */
        @Synchronized
        fun workerId(context: Context): String {
            // A file, not SharedPreferences: the app and the worker run in two
            // processes and must agree on one ID.
            val file = File(context.filesDir, "cluster_worker_id")
            file.takeIf { it.exists() }?.readText()?.trim()?.takeIf { it.isNotEmpty() }?.let { return it }
            val id = java.util.UUID.randomUUID().toString()
            file.writeText(id)
            return id
        }

        fun readStatus(context: Context): JSONObject =
            statusFile(context).takeIf { it.exists() }
                ?.let { runCatching { JSONObject(it.readText()) }.getOrNull() }
                ?: JSONObject().put("state", "stopped")

        fun availableRamMb(context: Context): Long {
            val am = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
            val info = ActivityManager.MemoryInfo()
            am.getMemoryInfo(info)
            return info.availMem / (1024 * 1024)
        }
    }

    /** Bound by the app (see ClusterChannel) only to share its priority. */
    override fun onBind(intent: Intent?): IBinder = android.os.Binder()

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            helping(this).delete()
            shutdown()
            return START_NOT_STICKY
        }
        try {
            startForeground(NOTIFICATION_ID, buildNotification("Starting…"))
        } catch (e: IllegalStateException) {
            Log.w(TAG, "Not allowed to help in the background now", e)
            stopSelf()
            return START_NOT_STICKY
        }
        // Sticky: Android starts it again (without an intent) if it had to end it.
        val restart = if (overnight(this).exists()) START_STICKY else START_NOT_STICKY
        if (running) {
            lastText = "" // shows its state again after "Starting…"
            // Overnight mode was turned off: don't wait for the charger any longer.
            if (paused && !overnight(this).exists()) synchronized(power) {
                unpluggedAt = 0
                power.notifyAll()
            }
            return restart
        }

        running = true
        val port = intent?.getIntExtra(EXTRA_PORT, DEFAULT_PORT) ?: DEFAULT_PORT
        val threads = intent?.getIntExtra(EXTRA_THREADS, 0)?.takeIf { it > 0 }
        if (!isCharging(this)) unpluggedAt = SystemClock.elapsedRealtime()
        registerReceiver(powerReceiver, IntentFilter(Intent.ACTION_POWER_CONNECTED).apply { addAction(Intent.ACTION_POWER_DISCONNECTED) })
        acquireLocks()
        writeStatus("starting")
        Thread({ serve(port, threads) }, "cluster-worker").start()
        return restart
    }

    private fun serve(port: Int, fixedThreads: Int?) {
        val cacheDir = File(filesDir, "cluster_cache").apply { mkdirs() }
        while (true) {
            // Measure before serving: free RAM and memory speed tell the
            // master how much to give this phone and how fast it runs.
            val threads = fixedThreads ?: ClusterNative.fastCoreCount()
            ramMb = availableRamMb(this)
            bandwidth = ClusterNative.nativeMemBandwidth(threads)
            Log.i(TAG, "Worker: $threads threads, ${ramMb} MB free, %.1f GB/s".format(bandwidth))
            advertise(port)
            writeStatus("running")
            startStatusLoop(threads.takeIf { fixedThreads == null })
            val error = ClusterNative.nativeServe(
                applicationInfo.nativeLibraryDir,
                "0.0.0.0:$port",
                cacheDir.absolutePath,
                threads.toLong()
            )
            if (!paused) {
                Log.e(TAG, "Worker exited: $error")
                writeStatus("error", error = error ?: "Worker stopped")
                shutdown()
                return
            }
            Log.i(TAG, "Paused until the phone is charging")
            unadvertise()
            writeStatus("paused")
            show("Paused · plug this phone in to help again")
            synchronized(power) {
                if (unpluggedAt != 0L) releaseLocks()
                while (unpluggedAt != 0L) power.wait()
            }
            Log.i(TAG, "Charging again")
            acquireLocks()
            paused = false
        }
    }

    /**
     * Every 2 s: which master is connected and what this worker holds. Also
     * follows Android taking cores away when the screen locks ([threads], null
     * to leave them alone), and pauses an idle, unplugged phone in overnight mode.
     */
    private fun startStatusLoop(threads: Int?) {
        Thread({
            var using = threads
            var cpu = Process.getElapsedCpuTime()
            var busyAt = SystemClock.elapsedRealtime()
            while (running && !paused) {
                val peer = ClusterNative.nativeWorkerPeer()
                val held = residentMb()
                writeStatus("running", peer = peer, heldMb = held)
                show(
                    if (peer != null) "Helping $peer · holding %.1f GB".format(held / 1024.0)
                    else "Ready · waiting for the main phone"
                )
                if (using != null) {
                    val cores = ClusterNative.fastCoreCount()
                    if (cores != using) {
                        Log.i(TAG, "Now using $cores threads instead of $using")
                        ClusterNative.nativeSetServeThreads(cores)
                        using = cores
                    }
                }
                val now = SystemClock.elapsedRealtime()
                val spent = Process.getElapsedCpuTime()
                if (spent - cpu > 300) busyAt = now
                cpu = spent
                val since = unpluggedAt
                if (since != 0L && now - maxOf(since, busyAt) > PAUSE_AFTER_MS && overnight(this).exists()) {
                    paused = true
                    ClusterNative.nativeStopServing()
                    break
                }
                Thread.sleep(2000)
            }
        }, "cluster-status").apply { isDaemon = true }.start()
    }

    @Volatile private var lastText = ""
    private fun show(text: String) {
        if (text == lastText) return
        getSystemService(NotificationManager::class.java).notify(NOTIFICATION_ID, buildNotification(text))
        lastText = text
    }

    /**
     * Whether Android is throttling this process: Samsung moves heavy
     * background work into an "abnormal" cpuset (slow cores only) and the
     * background cpu group. Measured on an S24: the worker lost its four
     * fastest cores and every token waited on it.
     */
    private fun isThrottled(): Boolean = runCatching {
        File("/proc/self/cgroup").readLines().any {
            it.endsWith("/abnormal") || it.endsWith("cpu:/background") || it.endsWith("cpuset:/background")
        }
    }.getOrDefault(false)

    private fun writeStatus(state: String, error: String? = null, peer: String? = null, heldMb: Long = 0) {
        val json = JSONObject()
            .put("state", state)
            .put("ramMb", ramMb)
            .put("bandwidth", bandwidth)
            .put("heldMb", heldMb)
            .put("throttled", isThrottled())
        if (error != null) json.put("error", error)
        if (peer != null) json.put("peer", peer)
        statusFile(this).writeText(json.toString())
    }

    /** This process's resident memory: mostly the model layers it holds. */
    private fun residentMb(): Long = File("/proc/self/status").readLines()
        .firstOrNull { it.startsWith("VmRSS:") }
        ?.filter { it.isDigit() }?.toLongOrNull()?.div(1024) ?: 0L

    /** Advertises this worker over NSD (mDNS) with what a master needs to plan. */
    private fun advertise(port: Int) {
        val info = NsdServiceInfo().apply {
            serviceName = "Thingkin ${Build.MODEL}"
            serviceType = SERVICE_TYPE
            setPort(port)
            setAttribute("ram", ramMb.toString())
            setAttribute("bw", "%.1f".format(java.util.Locale.US, bandwidth))
            setAttribute("model", Build.MODEL)
            setAttribute("v", "rpc7")
            setAttribute("id", workerId(this@ClusterWorkerService))
        }
        val listener = object : NsdManager.RegistrationListener {
            override fun onServiceRegistered(info: NsdServiceInfo) {
                Log.i(TAG, "Advertised as ${info.serviceName}")
            }
            override fun onRegistrationFailed(info: NsdServiceInfo, code: Int) {
                Log.e(TAG, "NSD registration failed ($code); pair by QR code instead")
            }
            override fun onServiceUnregistered(info: NsdServiceInfo) {}
            override fun onUnregistrationFailed(info: NsdServiceInfo, code: Int) {}
        }
        nsdManager = getSystemService(Context.NSD_SERVICE) as NsdManager
        nsdManager?.registerService(info, NsdManager.PROTOCOL_DNS_SD, listener)
        registration = listener
    }

    @Synchronized
    private fun acquireLocks() {
        val lock = wakeLock ?: (getSystemService(Context.POWER_SERVICE) as PowerManager)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Thingkin:ClusterWorker")
            .apply { setReferenceCounted(false) }
            .also { wakeLock = it }
        lock.acquire()
        wifi.hold(findable = true)
    }

    @Synchronized
    private fun releaseLocks() {
        wifi.release()
        wakeLock?.takeIf { it.isHeld }?.release()
    }

    private fun unadvertise() {
        try {
            registration?.let { nsdManager?.unregisterService(it) }
        } catch (e: IllegalArgumentException) {
            // Never registered.
        }
        registration = null
    }

    private fun shutdown() {
        running = false
        unadvertise()
        releaseLocks()
        if (readStatus(this).optString("state") != "error") writeStatus("stopped")
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
        // Also ends the native server and frees the model at once.
        Process.killProcess(Process.myPid())
    }

    private fun buildNotification(text: String) = NotificationCompat.Builder(this, ensureChannel())
        .setSmallIcon(android.R.drawable.ic_dialog_info)
        .setContentTitle("Helping another phone")
        .setContentText(text)
        .setPriority(NotificationCompat.PRIORITY_LOW)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .addAction(
            0, "Stop",
            PendingIntent.getService(
                this, 0,
                Intent(this, ClusterWorkerService::class.java).setAction(ACTION_STOP),
                PendingIntent.FLAG_IMMUTABLE
            )
        )
        .build()

    private fun ensureChannel(): String {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID, "Phone cluster worker", NotificationManager.IMPORTANCE_LOW
            ).apply { setSound(null, null) }
            getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        }
        return CHANNEL_ID
    }
}

package expo.modules.backgroundagents

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/**
 * Keeps the app working while agents do, with the phone locked or another app
 * open. The work itself is JavaScript: a headless task, which also keeps
 * JavaScript timers going (React Native stops them in the background
 * otherwise). The service ends when that task says all agents are done.
 */
class AgentService : HeadlessJsTaskService() {
  companion object {
    const val TASK = "CrewbitAgents"
    const val EXTRA_ROUTINE = "routineId"
    const val EXTRA_DUE = "dueAt"
    private const val ACTION_STOP = "expo.modules.backgroundagents.STOP"
    private const val NOTIFICATION_ID = 11

    /** Tells JavaScript that Stop was pressed on the notification. */
    @Volatile var onStop: (() -> Unit)? = null
    @Volatile private var running: AgentService? = null

    fun start(context: Context, routineId: String? = null, dueAt: Long = 0): Boolean = try {
      val intent = Intent(context, AgentService::class.java)
      if (routineId != null) intent.putExtra(EXTRA_ROUTINE, routineId).putExtra(EXTRA_DUE, dueAt)
      ContextCompat.startForegroundService(context, intent)
      true
    } catch (e: IllegalStateException) {
      // Android doesn't allow starting it right now (app in the background without an exact alarm).
      Log.w("Thingkin", "Couldn't start the background service", e)
      false
    }

    fun setStatus(title: String, text: String) {
      running?.let { Notifications.show(it, NOTIFICATION_ID, it.notification(title, text)) }
    }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      onStop?.invoke() ?: stopSelf()
      return START_NOT_STICKY
    }
    running = this
    val type = if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0
    try {
      ServiceCompat.startForeground(this, NOTIFICATION_ID, notification("Thingkin", "Starting…"), type)
    } catch (e: IllegalStateException) {
      Log.w("Thingkin", "Not allowed to run in the background now", e)
      stopSelf()
      return START_NOT_STICKY
    }
    super.onStartCommand(intent, flags, startId)
    // A routine that Android cut short is started again; a chat can't be.
    return if (intent?.hasExtra(EXTRA_ROUTINE) == true) START_REDELIVER_INTENT else START_NOT_STICKY
  }

  override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig {
    val data = Arguments.createMap()
    intent?.getStringExtra(EXTRA_ROUTINE)?.let {
      data.putString(EXTRA_ROUTINE, it)
      data.putDouble(EXTRA_DUE, intent.getLongExtra(EXTRA_DUE, 0).toDouble())
    }
    // Eight hours at most: thorough research takes a night, and a stuck task mustn't go on for ever.
    return HeadlessJsTaskConfig(TASK, data, 8 * 3600 * 1000L, true)
  }

  override fun onDestroy() {
    if (running === this) running = null
    super.onDestroy()
  }

  private fun notification(title: String, text: String) =
    Notifications.builder(this, Notifications.WORKING)
      .setContentTitle(title)
      .setContentText(text)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setContentIntent(Notifications.openApp(this, null))
      .addAction(
        0, "Stop",
        PendingIntent.getService(
          this, 0, Intent(this, AgentService::class.java).setAction(ACTION_STOP), PendingIntent.FLAG_IMMUTABLE,
        ),
      )
      .setCategory(NotificationCompat.CATEGORY_PROGRESS)
      .build()
}

package expo.modules.backgroundagents

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import com.facebook.react.HeadlessJsTaskService
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId
import java.time.ZonedDateTime

/**
 * Alarms for the user's routines. The schedule is kept here too, so alarms can
 * be set again after a restart without opening the app.
 */
object Routines {
  private const val SCHEDULE = "schedule"
  private const val FIRED = "fired:"
  private const val SIX_HOURS = 6 * 3600 * 1000L

  const val ACTION_RUN = "expo.modules.backgroundagents.RUN"
  const val ACTION_NOTIFY = "expo.modules.backgroundagents.NOTIFY"

  private fun prefs(context: Context) = context.getSharedPreferences("crewbit_routines", Context.MODE_PRIVATE)
  private fun alarms(context: Context) = context.getSystemService(AlarmManager::class.java)
  private fun stored(context: Context) = JSONArray(prefs(context).getString(SCHEDULE, "[]"))
  private fun JSONArray.items() = (0 until length()).map { getJSONObject(it) }

  /** [json]: [{id, name, minutes, days (0 = Sunday), lead (minutes)}], enabled routines only. */
  @Synchronized
  fun save(context: Context, json: String) {
    val next = JSONArray(json)
    val ids = next.items().map { it.getString("id") }.toSet()
    val edit = prefs(context).edit().putString(SCHEDULE, json)
    for (old in stored(context).items().map { it.getString("id") }) {
      if (old !in ids) {
        alarms(context).cancel(runIntent(context, old, 0))
        edit.remove(FIRED + old)
      }
    }
    edit.apply()
    scheduleAll(context)
  }

  @Synchronized
  fun scheduleAll(context: Context) = stored(context).items().forEach { schedule(context, it) }

  /** After a restart: also starts a report whose time passed while the phone was off. */
  @Synchronized
  fun scheduleAfterBoot(context: Context) {
    val now = System.currentTimeMillis()
    for (r in stored(context).items()) {
      val id = r.getString("id")
      val fired = prefs(context).getLong(FIRED + id, 0)
      val missed = dueTimes(r, now).lastOrNull { it <= now }
      // `fired` is 0 for a routine that never ran, which may just be new.
      if (missed != null && fired in 1 until missed && now - missed < SIX_HOURS) fire(context, id, missed)
      schedule(context, r)
    }
  }

  /** The alarm went off: start the agents and set the next one. */
  @Synchronized
  fun fire(context: Context, id: String, dueAt: Long) {
    val routine = stored(context).items().find { it.getString("id") == id } ?: return
    prefs(context).edit().putLong(FIRED + id, dueAt).apply()
    HeadlessJsTaskService.acquireWakeLockNow(context)
    // A look at new messages can wait for the next one.
    if (!AgentService.start(context, id, dueAt) && !id.startsWith("messages:")) {
      Notifications.ready(context, routine.getString("name"), "Android didn't let this start. Open Thingkin to get your report.", null)
    }
    schedule(context, routine)
  }

  /** Report times around [now], oldest first. */
  private fun dueTimes(r: JSONObject, now: Long): List<Long> {
    val days = r.getJSONArray("days").let { d -> (0 until d.length()).map { d.getInt(it) } }
    val minutes = r.getInt("minutes")
    val today = Instant.ofEpochMilli(now).atZone(ZoneId.systemDefault()).toLocalDate()
    return (-8L..8L).map { today.plusDays(it) }
      .filter { it.dayOfWeek.value % 7 in days }
      .map { ZonedDateTime.of(it, java.time.LocalTime.of(minutes / 60, minutes % 60), ZoneId.systemDefault()).toInstant().toEpochMilli() }
  }

  private fun schedule(context: Context, r: JSONObject) {
    val id = r.getString("id")
    val now = System.currentTimeMillis()
    val fired = prefs(context).getLong(FIRED + id, 0)
    val due = dueTimes(r, now).firstOrNull { it > now && it > fired }
    if (due == null) {
      alarms(context).cancel(runIntent(context, id, 0))
      return
    }
    // Set for sooner than it usually takes: start right away.
    val start = maxOf(due - r.getLong("lead") * 60_000, now + 1000)
    setAlarm(context, start, runIntent(context, id, due))
  }

  fun notifyAt(context: Context, at: Long, title: String, text: String, chat: String?) {
    if (at <= System.currentTimeMillis()) return Notifications.ready(context, title, text, chat)
    val intent = Intent(context, RoutineReceiver::class.java)
      .setAction(ACTION_NOTIFY)
      .setData(Uri.fromParts("crewbit", "ready/$chat", null))
      .putExtra("title", title).putExtra("text", text).putExtra("chat", chat)
    setAlarm(context, at, PendingIntent.getBroadcast(context, 0, intent, FLAGS))
  }

  private const val FLAGS = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

  // The data makes each routine's alarm its own; extras alone don't.
  private fun runIntent(context: Context, id: String, dueAt: Long): PendingIntent = PendingIntent.getBroadcast(
    context, 0,
    Intent(context, RoutineReceiver::class.java).setAction(ACTION_RUN)
      .setData(Uri.fromParts("crewbit", "routine/$id", null))
      .putExtra("id", id).putExtra("dueAt", dueAt),
    FLAGS,
  )

  private fun setAlarm(context: Context, at: Long, intent: PendingIntent) {
    val alarms = alarms(context)
    if (Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms()) {
      alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, intent)
    } else {
      alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, intent)
    }
  }
}

class RoutineReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      Routines.ACTION_RUN -> intent.getStringExtra("id")?.let { Routines.fire(context, it, intent.getLongExtra("dueAt", 0)) }
      Routines.ACTION_NOTIFY ->
        Notifications.ready(context, intent.getStringExtra("title") ?: "Thingkin", intent.getStringExtra("text") ?: "", intent.getStringExtra("chat"))
      Intent.ACTION_BOOT_COMPLETED -> Routines.scheduleAfterBoot(context)
      else -> Routines.scheduleAll(context)
    }
  }
}

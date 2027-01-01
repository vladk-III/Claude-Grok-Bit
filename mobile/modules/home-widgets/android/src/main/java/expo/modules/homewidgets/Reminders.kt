package expo.modules.homewidgets

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import org.json.JSONObject

/**
 * Reminds of what is due, also with Thingkin closed: one alarm for the next reminder,
 * set again whenever something changes. Which one that is comes from the same program
 * the widgets use (shared/src/apps/todo.ts).
 */
object Reminders {
  private const val CHANNEL = "reminders"
  private const val TAG = "reminder"
  private const val DAY = 24 * 3600_000L
  private const val FIXED = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
  const val RING = "expo.modules.homewidgets.RING"
  const val LOOK = "expo.modules.homewidgets.LOOK"
  const val ANSWER = "expo.modules.homewidgets.ANSWER"

  private fun prefs(context: Context) = context.getSharedPreferences("crewbit-reminders", Context.MODE_PRIVATE)

  /** Whether the phone's owner lets Thingkin remind them. */
  fun allowed(context: Context) = Build.VERSION.SDK_INT < 33 || context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

  /** Shows what is due by now and sets the alarm for what comes next. */
  @Synchronized
  fun refresh(context: Context) {
    val now = System.currentTimeMillis()
    // An alarm that should have gone off already, for instance while the phone was off.
    val waiting = prefs(context).getLong("next", 0)
    val from = if (waiting in 1..now) maxOf(waiting - 1, now - DAY) else now
    // Back an hour: an event may be added when the time to announce it has already passed.
    val (found, look) = WidgetStore.reminders(context, minOf(from, now - 3600_000L))
    fun isEvent(r: JSONObject) = r.getString("app") == WidgetStore.TODAY && r.getString("row").startsWith("event_")
    val known = prefs(context).getStringSet("events", null)
    val all = found.filter { it.getLong("at") > from || (isEvent(it) && known != null && it.getString("row") !in known) }
    all.filter { it.getLong("at") <= now && it.optLong("until", now) >= now }.forEach { show(context, it) }
    val next = all.map { it.getLong("at") }.filter { it > now }.minOrNull()
    prefs(context).edit().putLong("next", next ?: 0).putStringSet("events", found.filter(::isEvent).map { it.getString("row") }.toSet()).commit()
    CalendarWatch.start(context)

    val alarms = context.getSystemService(AlarmManager::class.java) ?: return
    // Android tells of every change in the calendar (CalendarWatch); this is only in case it ever doesn't.
    val again = PendingIntent.getBroadcast(context, 1, Intent(context, ReminderReceiver::class.java).setAction(LOOK), FIXED)
    if (look) alarms.set(AlarmManager.RTC, now + 30 * 60_000L, again) else alarms.cancel(again)
    val ring = PendingIntent.getBroadcast(context, 0, Intent(context, ReminderReceiver::class.java).setAction(RING), FIXED)
    if (next == null) alarms.cancel(ring)
    else if (Build.VERSION.SDK_INT < 31 || alarms.canScheduleExactAlarms()) alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, ring)
    else alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, ring)
  }

  private fun show(context: Context, r: JSONObject) {
    if (!allowed(context)) return
    val manager = context.getSystemService(NotificationManager::class.java) ?: return
    manager.createNotificationChannel(NotificationChannel(CHANNEL, "Reminders", NotificationManager.IMPORTANCE_HIGH))
    val app = r.getString("app")
    val row = r.getString("row")
    fun answer(how: String): PendingIntent = PendingIntent.getBroadcast(
      context, 0,
      Intent(context, ReminderReceiver::class.java).setAction(ANSWER).setData(Uri.fromParts("crewbit-reminder", "$app/$how/$row", null))
        .putExtra("app", app).putExtra("row", row).putExtra("how", how),
      FIXED,
    )
    fun link(address: String): PendingIntent = PendingIntent.getActivity(context, 0, Intent(Intent.ACTION_VIEW, Uri.parse(address)).setPackage(context.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), FIXED)
    val note = NotificationCompat.Builder(context, CHANNEL)
        .setSmallIcon(R.drawable.crewbit_icon_done)
        .setContentTitle(r.getString("title"))
        .setContentText(r.getString("text"))
        .setCategory(NotificationCompat.CATEGORY_REMINDER)
        .setPriority(NotificationCompat.PRIORITY_HIGH)
        .setWhen(r.getLong("at"))
        .setAutoCancel(true)
        .setContentIntent(link("crewbit://app/$app"))
    if (app == WidgetStore.TODAY) {
      // About the day as a whole: its own buttons, or none.
      // Goes by itself once it is no use any more: a meeting that has begun, a morning that is over.
      if (r.has("until")) note.setTimeoutAfter(r.getLong("until") + 15 * 60_000L - System.currentTimeMillis())
      note.setStyle(NotificationCompat.BigTextStyle().bigText(r.getString("text")))
      val buttons = r.optJSONArray("buttons")
      for (i in 0 until (buttons?.length() ?: 0)) {
        val b = buttons!!.getJSONObject(i)
        note.addAction(0, b.getString("text"), if (b.has("open")) link(b.getString("open")) else answer(b.getString("how")))
      }
    } else {
      note.addAction(0, "Done", answer("done")).addAction(0, "In an hour", answer("later")).addAction(0, "Tomorrow", answer("tomorrow"))
    }
    manager.notify(TAG, id(app, row), note.build())
  }

  private fun id(app: String, row: String) = "$app/$row".hashCode()

  /** A button on a reminder. The app stores it the next time it runs, as with a tap in a widget. */
  fun answer(context: Context, app: String, row: String, how: String) {
    context.getSystemService(NotificationManager::class.java)?.cancel(TAG, id(app, row))
    if (WidgetStore.act(context, app, "remind:$how:$row")) HomeWidget.onTap?.invoke()
    HomeWidget.updateAll(context)
  }
}

class ReminderReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action == Reminders.ANSWER) {
      Reminders.answer(context, intent.getStringExtra("app") ?: return, intent.getStringExtra("row") ?: return, intent.getStringExtra("how") ?: return)
    } else Reminders.refresh(context)
  }
}

package expo.modules.backgroundagents

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

object Notifications {
  const val WORKING = "agents-working"
  const val READY = "agents-ready"
  const val EXTRA_CHAT = "crewbitChat"

  fun allowed(context: Context): Boolean =
    NotificationManagerCompat.from(context).areNotificationsEnabled() &&
      (Build.VERSION.SDK_INT < 33 ||
        ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED)

  fun builder(context: Context, channel: String): NotificationCompat.Builder {
    val manager = context.getSystemService(NotificationManager::class.java)
    manager.createNotificationChannel(
      NotificationChannel(WORKING, "Agents working", NotificationManager.IMPORTANCE_LOW),
    )
    manager.createNotificationChannel(
      NotificationChannel(READY, "Answers and reports", NotificationManager.IMPORTANCE_DEFAULT),
    )
    return NotificationCompat.Builder(context, channel).setSmallIcon(android.R.drawable.stat_notify_chat)
  }

  fun show(context: Context, id: Int, notification: Notification) {
    if (allowed(context)) context.getSystemService(NotificationManager::class.java).notify(id, notification)
  }

  /** "Your answer is ready"; opens [chat] when tapped. */
  fun ready(context: Context, title: String, text: String, chat: String?) {
    val id = (chat ?: title).hashCode()
    show(
      context, id,
      builder(context, READY)
        .setContentTitle(title)
        .setContentText(text)
        .setStyle(NotificationCompat.BigTextStyle().bigText(text))
        .setAutoCancel(true)
        .setContentIntent(openApp(context, chat))
        .build(),
    )
  }

  fun openApp(context: Context, chat: String?): PendingIntent? {
    val intent = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
    if (chat != null) intent.putExtra(EXTRA_CHAT, chat)
    return PendingIntent.getActivity(
      context, chat?.hashCode() ?: 0, intent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
  }
}

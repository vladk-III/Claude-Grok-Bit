package expo.modules.chatmessages

import android.app.Notification
import android.content.pm.ApplicationInfo
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Log
import androidx.core.app.NotificationCompat
import java.util.concurrent.Executors

/**
 * Keeps the messages chat apps show in their notifications, so agents can look them up.
 * Everything that isn't a chat message (and every one-time code) is ignored.
 */
class ChatListener : NotificationListenerService() {
  private val worker = Executors.newSingleThreadExecutor()

  override fun onListenerConnected() {
    val waiting = runCatching { activeNotifications }.getOrNull() ?: return
    worker.execute {
      if (MessageStore.isOn(this)) MessageStore.get(this).prune()
      waiting.forEach(::keep)
    }
  }

  override fun onNotificationPosted(sbn: StatusBarNotification) {
    worker.execute { keep(sbn) }
  }

  override fun onDestroy() {
    worker.shutdown()
    super.onDestroy()
  }

  private fun keep(sbn: StatusBarNotification) {
    try {
      if (sbn.packageName == packageName || !MessageStore.isOn(this)) return
      val style = NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(sbn.notification) ?: return
      val chat = style.conversationTitle?.toString().orEmpty()
      val app = appName(sbn)
      for (m in style.messages) {
        val text = m.text?.toString()?.trim().orEmpty()
        // No sender means it's the user's own reply.
        val sender = m.person?.name?.toString() ?: continue
        if (text.isEmpty() || isCode(text)) continue
        MessageStore.get(this).add(app, chat, sender, text, m.timestamp)
      }
    } catch (e: Exception) {
      Log.w("CrewbitChats", "Couldn't read a notification from ${sbn.packageName}", e)
    }
  }

  private fun appName(sbn: StatusBarNotification): String {
    KNOWN[sbn.packageName]?.let { return it }
    @Suppress("DEPRECATION")
    val info = sbn.notification.extras.getParcelable<ApplicationInfo>("android.appInfo")
    return info?.loadLabel(packageManager)?.toString() ?: sbn.packageName
  }

  private fun isCode(text: String) = CODE_WORD.containsMatchIn(text) && CODE_NUMBER.containsMatchIn(text)

  companion object {
    private val CODE_WORD = Regex("\\b(code|otp|passcode|pin|password|verification|verify|2fa)\\b", RegexOption.IGNORE_CASE)
    private val CODE_NUMBER = Regex("\\b(\\d{4,8}|\\d{3}[ -]\\d{3}|[A-Z]-\\d{4,8})\\b")
    private val KNOWN = mapOf(
      "com.whatsapp" to "WhatsApp",
      "com.whatsapp.w4b" to "WhatsApp",
      "com.facebook.orca" to "Messenger",
      "org.thoughtcrime.securesms" to "Signal",
      "org.telegram.messenger" to "Telegram",
      "org.telegram.messenger.web" to "Telegram",
      "com.instagram.android" to "Instagram",
      "com.discord" to "Discord",
      "com.Slack" to "Slack",
      "com.microsoft.teams" to "Teams",
      "com.google.android.apps.dynamite" to "Google Chat",
      "com.google.android.apps.messaging" to "Messages",
      "com.samsung.android.messaging" to "Messages"
    )
  }
}

package expo.modules.chatmessages

import android.content.ComponentName
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.service.notification.NotificationListenerService
import androidx.core.app.NotificationManagerCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class ChatMessagesModule : Module() {
  private val context
    get() = requireNotNull(appContext.reactContext) { "React Application Context is null" }
  private val listener
    get() = ComponentName(context, ChatListener::class.java)

  private fun allowed() = NotificationManagerCompat.getEnabledListenerPackages(context).contains(context.packageName)

  private fun open(intent: Intent) = context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))

  override fun definition() = ModuleDefinition {
    Name("ChatMessages")

    /** Switched on in the app and allowed in the phone's settings. */
    Function("isConnected") { MessageStore.isOn(context) && allowed() }

    Function("setOn") { on: Boolean ->
      MessageStore.setOn(context, on)
      if (on) {
        // Already allowed: have Android start it now, so waiting messages are taken in.
        if (allowed()) NotificationListenerService.requestRebind(listener)
      } else {
        MessageStore.get(context).clear()
      }
    }

    /** The phone's switch for this app. */
    Function("openAccessSettings") {
      val list = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        val own = Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
          .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, listener.flattenToString())
        try {
          open(own)
          return@Function
        } catch (_: Exception) {
          // Not on this phone; the full list has it too.
        }
      }
      open(list)
    }

    /** App info, where "Allow restricted settings" is for apps installed from a file. */
    Function("openAppInfo") {
      open(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)))
    }

    AsyncFunction("read") { sinceMillis: Double, limit: Int ->
      MessageStore.get(context).read(sinceMillis.toLong(), limit)
    }
  }
}

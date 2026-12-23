package expo.modules.backgroundagents

import android.content.Context
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Keeps agents running in the background, starts routines on time and shows notifications. */
class BackgroundAgentsModule : Module() {
  private val context: Context
    get() = requireNotNull(appContext.reactContext) { "React Application Context is null" }

  /** Chat of a notification that was tapped while the app was open. */
  @Volatile private var tappedChat: String? = null

  override fun definition() = ModuleDefinition {
    Name("BackgroundAgents")
    Events("onStop", "onOpenChat")

    OnCreate { AgentService.onStop = { sendEvent("onStop") } }
    OnDestroy { AgentService.onStop = null }

    OnNewIntent { intent ->
      intent.getStringExtra(Notifications.EXTRA_CHAT)?.let {
        tappedChat = it
        sendEvent("onOpenChat")
      }
    }

    /** False when Android won't allow it now. */
    Function("start") { AgentService.start(context) }
    Function("setStatus") { title: String, text: String -> AgentService.setStatus(title, text) }
    Function("setRoutines") { json: String -> Routines.save(context, json) }
    Function("notifyAt") { at: Double, title: String, text: String, chat: String? ->
      Routines.notifyAt(context, at.toLong(), title, text, chat)
    }
    Function("notificationsAllowed") { Notifications.allowed(context) }

    /** The chat to open because its notification was tapped, once. */
    Function("takeTappedChat") {
      val intent = appContext.currentActivity?.intent
      val chat = tappedChat ?: intent?.getStringExtra(Notifications.EXTRA_CHAT)
      tappedChat = null
      intent?.removeExtra(Notifications.EXTRA_CHAT)
      chat
    }
  }
}

package expo.modules.homewidgets

import android.content.Context
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Hands the apps to their home-screen widgets, and takes in what was changed there. */
class HomeWidgetsModule : Module() {
  private val context: Context
    get() = requireNotNull(appContext.reactContext) { "React Application Context is null" }

  override fun definition() = ModuleDefinition {
    Name("HomeWidgets")
    Events("onTap")

    OnCreate {
      HomeWidget.onTap = { sendEvent("onTap") }
      appContext.reactContext?.let { DumpTile.addShortcut(it) }
    }
    OnDestroy { HomeWidget.onTap = null }

    Function("setApps") { json: String -> if (WidgetStore.setApps(context, json)) HomeWidget.updateAll(context) else Reminders.refresh(context) }
    Function("taps") { WidgetStore.changes(context).toString() }
    Function("clearTaps") { keys: List<String> -> WidgetStore.clear(context, keys.toSet()) }
    Function("available") { true }
    Function("pin") { app: String -> HomeWidget.pin(context, app) }
  }
}

package expo.modules.homewidgets

import android.content.Context
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Hands the apps to their home-screen widgets, and takes in what was ticked there. */
class HomeWidgetsModule : Module() {
  private val context: Context
    get() = requireNotNull(appContext.reactContext) { "React Application Context is null" }

  override fun definition() = ModuleDefinition {
    Name("HomeWidgets")
    Events("onTap")

    OnCreate { HomeWidget.onTap = { sendEvent("onTap") } }
    OnDestroy { HomeWidget.onTap = null }

    Function("setApps") { json: String -> if (WidgetStore.setApps(context, json)) HomeWidget.updateAll(context) }
    Function("taps") { WidgetStore.taps(context).toString() }
    Function("clearTaps") { keys: List<String> -> WidgetStore.clearTaps(context, keys.toSet()) }
    Function("available") { true }
    Function("pin") { app: String -> HomeWidget.pin(context, app) }
  }
}

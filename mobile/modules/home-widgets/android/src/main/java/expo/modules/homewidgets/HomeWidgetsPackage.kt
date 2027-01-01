package expo.modules.homewidgets

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Bundle
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener
import java.lang.ref.WeakReference

/**
 * Makes a tap on a widget (or on a report's notification) arrive when Android had
 * closed Thingkin in the background. Android then brings back the old screen with
 * the intent it was first opened with and delivers the tap before the app can hear
 * it, so the tap has to become the screen's own intent, which the app asks for.
 */
class HomeWidgetsPackage : Package {
  override fun createReactActivityLifecycleListeners(activityContext: Context): List<ReactActivityLifecycleListener> =
    listOf(object : ReactActivityLifecycleListener {
      private var current = WeakReference<Activity>(null)

      override fun onCreate(activity: Activity, savedInstanceState: Bundle?) {
        current = WeakReference(activity)
        if (!fromWidget(activity.intent)) return
        // The same screen brought back later: its widget tap was dealt with long ago.
        if (!WidgetStore.firstOpening(activity, activity.taskId)) activity.intent = Intent(Intent.ACTION_MAIN)
      }

      override fun onNewIntent(intent: Intent?): Boolean {
        if (intent != null) current.get()?.intent = intent
        return false
      }

      private fun fromWidget(intent: Intent?) = intent?.data?.let { it.scheme == "crewbit" && it.host == "app" } == true
    })
}

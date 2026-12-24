package expo.modules.homewidgets

import android.app.Activity
import android.app.AlertDialog
import android.appwidget.AppWidgetManager
import android.content.Intent
import android.os.Bundle

/** Asks which app a widget shows. */
class PickAppActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val widget = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
    val result = Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widget)
    setResult(RESULT_CANCELED, result)
    if (widget == AppWidgetManager.INVALID_APPWIDGET_ID) return finish()

    val apps = WidgetStore.apps(this)
    val dialog = AlertDialog.Builder(this).setOnDismissListener { finish() }
    if (apps.isEmpty()) {
      dialog.setTitle("No apps yet").setMessage("Ask your agents in Crewbit to build one, for example a shopping list. Then add the widget.").setPositiveButton("OK", null)
    } else {
      dialog.setTitle("Which app?").setItems(apps.map { "${it.getString("icon")}  ${it.getString("name")}" }.toTypedArray()) { _, i ->
        WidgetStore.show(this, widget, apps[i].getString("id"))
        HomeWidget.updateAll(this)
        setResult(RESULT_OK, result)
      }
    }
    dialog.show()
  }
}

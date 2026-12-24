package expo.modules.homewidgets

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Paint
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeParseException
import java.time.temporal.ChronoUnit

/** An app built by the agents, as a widget on the home screen. */
class HomeWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    ids.forEach { manager.updateAppWidget(it, render(context, manager, it)) }
    refreshAtMidnight(context)
  }

  override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) =
    manager.updateAppWidget(id, render(context, manager, id))

  override fun onDeleted(context: Context, ids: IntArray) = ids.forEach { WidgetStore.forget(context, it) }

  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      TICK -> {
        val tap = JSONObject()
        for (name in listOf("app", "table", "row", "field")) tap.put(name, intent.getStringExtra(name) ?: return)
        WidgetStore.addTap(context, tap.put("value", intent.getBooleanExtra("value", true)))
        updateAll(context)
        onTap?.invoke()
      }
      PINNED -> {
        val id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
        val app = intent.getStringExtra("app")
        if (id != AppWidgetManager.INVALID_APPWIDGET_ID && app != null) {
          WidgetStore.show(context, id, app)
          updateAll(context)
        }
      }
      NEW_DAY, Intent.ACTION_TIME_CHANGED, Intent.ACTION_TIMEZONE_CHANGED -> updateAll(context)
      else -> super.onReceive(context, intent)
    }
  }

  companion object {
    private const val TICK = "expo.modules.homewidgets.TICK"
    private const val PINNED = "expo.modules.homewidgets.PINNED"
    private const val NEW_DAY = "expo.modules.homewidgets.NEW_DAY"
    private const val HEADER = 56
    private const val NUMBER = 52
    private const val ROW = 44
    private const val FIXED = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

    /** Tells the running app that a row was ticked. */
    @Volatile var onTap: (() -> Unit)? = null

    fun updateAll(context: Context) {
      val manager = AppWidgetManager.getInstance(context)
      manager.getAppWidgetIds(ComponentName(context, HomeWidget::class.java)).forEach { manager.updateAppWidget(it, render(context, manager, it)) }
      refreshAtMidnight(context)
    }

    /** Asks the home screen to place a widget that shows this app. */
    fun pin(context: Context, app: String): Boolean {
      val manager = AppWidgetManager.getInstance(context)
      if (!manager.isRequestPinAppWidgetSupported) return false
      // The home screen adds the new widget's number, so this one has to be mutable.
      val placed = PendingIntent.getBroadcast(context, app.hashCode(), own(context, PINNED).putExtra("app", app), PendingIntent.FLAG_UPDATE_CURRENT or mutable())
      return manager.requestPinAppWidget(ComponentName(context, HomeWidget::class.java), null, placed)
    }

    private fun mutable() = if (android.os.Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0

    private fun own(context: Context, action: String) = Intent(context, HomeWidget::class.java).setAction(action)

    /** Not to the second, and only once the phone is awake anyway. */
    private fun refreshAtMidnight(context: Context) {
      val alarms = context.getSystemService(AlarmManager::class.java)
      val midnight = LocalDate.now().plusDays(1).atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli()
      val intent = PendingIntent.getBroadcast(context, 0, own(context, NEW_DAY), FIXED)
      if (AppWidgetManager.getInstance(context).getAppWidgetIds(ComponentName(context, HomeWidget::class.java)).isEmpty()) alarms.cancel(intent)
      else alarms.set(AlarmManager.RTC, midnight + 1000, intent)
    }

    private fun open(context: Context, app: String, add: Boolean): PendingIntent {
      val intent = Intent(Intent.ACTION_VIEW, Uri.parse("crewbit://app/$app${if (add) "?add=1" else ""}"))
        .setPackage(context.packageName)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      return PendingIntent.getActivity(context, 0, intent, FIXED)
    }

    private fun render(context: Context, manager: AppWidgetManager, widget: Int): RemoteViews {
      val views = RemoteViews(context.packageName, R.layout.crewbit_widget)
      views.removeAllViews(R.id.crewbit_numbers)
      views.removeAllViews(R.id.crewbit_rows)
      val app = WidgetStore.shownBy(context, widget)?.let { id -> WidgetStore.apps(context).find { it.getString("id") == id } }
      if (app == null) {
        val pick = Intent(context, PickAppActivity::class.java)
          .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widget)
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
        views.setTextViewText(R.id.crewbit_title, "Crewbit")
        note(views, "Tap to choose an app")
        views.setOnClickPendingIntent(android.R.id.background, PendingIntent.getActivity(context, widget, pick, FIXED))
        return views
      }

      val id = app.getString("id")
      val size = manager.getAppWidgetOptions(widget)
      // Upright, a widget is as narrow as its minimum and as tall as its maximum.
      val width = size.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 180).coerceAtLeast(100)
      var room = size.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 180).coerceAtLeast(100) - HEADER

      views.setTextViewText(R.id.crewbit_title, "${app.getString("icon")} ${app.getString("name")}")
      views.setOnClickPendingIntent(android.R.id.background, open(context, id, false))

      val numbers = app.getJSONArray("numbers")
      val fits = if (room < NUMBER) 0 else minOf(numbers.length(), (width / 120).coerceAtLeast(1))
      val day = daysSince(app.getString("from"))
      for (i in 0 until fits) {
        val number = numbers.getJSONObject(i)
        val values = number.getJSONArray("values")
        val cell = RemoteViews(context.packageName, R.layout.crewbit_widget_number)
        cell.setTextViewText(R.id.crewbit_value, values.getString(day.coerceIn(0, values.length() - 1)))
        cell.setTextViewText(R.id.crewbit_label, number.getString("label"))
        views.addView(R.id.crewbit_numbers, cell)
      }
      if (fits > 0) room -= NUMBER

      val list = app.optJSONObject("list")
      if (list == null) {
        if (numbers.length() == 0) note(views, "Tap to open")
        return views
      }
      views.setViewVisibility(R.id.crewbit_add, View.VISIBLE)
      views.setContentDescription(R.id.crewbit_add, "Add to ${app.getString("name")}")
      views.setOnClickPendingIntent(R.id.crewbit_add, open(context, id, true))

      val rows = list.getJSONArray("rows")
      if (rows.length() == 0 && room >= 24) note(views, "Nothing here yet. Tap + to add.")
      val taps = WidgetStore.taps(context)
      for (i in 0 until minOf(rows.length(), room / ROW)) {
        views.addView(R.id.crewbit_rows, row(context, id, list, rows.getJSONObject(i), taps))
      }
      return views
    }

    private fun row(context: Context, app: String, list: JSONObject, row: JSONObject, taps: org.json.JSONArray): RemoteViews {
      val view = RemoteViews(context.packageName, R.layout.crewbit_widget_row)
      val title = row.getString("title")
      view.setTextViewText(R.id.crewbit_row_title, title)
      view.setTextViewText(R.id.crewbit_row_sub, row.getString("sub"))
      view.setViewVisibility(R.id.crewbit_row_sub, if (row.getString("sub").isEmpty()) View.GONE else View.VISIBLE)
      view.setTextViewText(R.id.crewbit_row_value, row.getString("value"))
      if (!list.has("tick")) return view

      val done = WidgetStore.isDone(app, row, taps)
      view.setViewVisibility(R.id.crewbit_check, View.VISIBLE)
      view.setImageViewResource(R.id.crewbit_check, if (done) R.drawable.crewbit_widget_done else R.drawable.crewbit_widget_open)
      view.setContentDescription(R.id.crewbit_check, "${if (done) "Untick" else "Tick"} $title")
      view.setInt(R.id.crewbit_row_title, "setPaintFlags", Paint.ANTI_ALIAS_FLAG or if (done) Paint.STRIKE_THRU_TEXT_FLAG else 0)
      val tick = own(context, TICK)
        // Tells this row's button apart from the others.
        .setData(Uri.parse("crewbit-tick:$app/${row.getString("id")}"))
        .putExtra("app", app)
        .putExtra("table", list.getString("table"))
        .putExtra("row", row.getString("id"))
        .putExtra("field", list.getString("tick"))
        .putExtra("value", !done)
      view.setOnClickPendingIntent(R.id.crewbit_check, PendingIntent.getBroadcast(context, 0, tick, FIXED))
      return view
    }

    private fun note(views: RemoteViews, text: String) {
      views.setTextViewText(R.id.crewbit_note, text)
      views.setViewVisibility(R.id.crewbit_note, View.VISIBLE)
    }

    private fun daysSince(day: String): Int = try {
      ChronoUnit.DAYS.between(LocalDate.parse(day), LocalDate.now()).toInt()
    } catch (_: DateTimeParseException) {
      0
    }
  }
}

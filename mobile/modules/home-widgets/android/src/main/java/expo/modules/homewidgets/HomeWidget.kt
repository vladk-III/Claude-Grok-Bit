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
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import org.json.JSONObject
import java.time.LocalDate
import java.time.ZoneId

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
      PRESS -> {
        val id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
        if (press(context, id, intent.getStringExtra("act") ?: return)) onTap?.invoke()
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
    private const val PRESS = "expo.modules.homewidgets.PRESS"
    private const val PINNED = "expo.modules.homewidgets.PINNED"
    private const val NEW_DAY = "expo.modules.homewidgets.NEW_DAY"
    private const val FIXED = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE

    /** Tells the running app that something was changed on the home screen. */
    @Volatile var onTap: (() -> Unit)? = null

    /** Carries out a tap and redraws. True when there is something new for the app to store. */
    fun press(context: Context, widget: Int, act: String): Boolean {
      val changed = WidgetStore.press(context, widget, act)
      // The same app may be on the home screen more than once.
      if (changed) updateAll(context) else AppWidgetManager.getInstance(context).let { it.updateAppWidget(widget, render(context, it, widget)) }
      return changed
    }

    fun updateAll(context: Context) {
      val manager = AppWidgetManager.getInstance(context)
      manager.getAppWidgetIds(ComponentName(context, HomeWidget::class.java)).forEach { manager.updateAppWidget(it, render(context, manager, it)) }
      refreshAtMidnight(context)
      Reminders.refresh(context)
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

    /** Not to the second, and only once the phone is awake anyway. The one with the calendar follows it every hour. */
    private fun refreshAtMidnight(context: Context) {
      val alarms = context.getSystemService(AlarmManager::class.java)
      val midnight = LocalDate.now().plusDays(1).atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli()
      val intent = PendingIntent.getBroadcast(context, 0, own(context, NEW_DAY), FIXED)
      val widgets = AppWidgetManager.getInstance(context).getAppWidgetIds(ComponentName(context, HomeWidget::class.java))
      val day = widgets.any { WidgetStore.shownBy(context, it) == WidgetStore.TODAY }
      if (widgets.isEmpty()) alarms.cancel(intent)
      else alarms.set(AlarmManager.RTC, if (day) minOf(midnight + 1000, System.currentTimeMillis() + 3600_000) else midnight + 1000, intent)
    }

    private fun open(context: Context, app: String, add: Boolean): PendingIntent {
      val intent = Intent(Intent.ACTION_VIEW, Uri.parse("crewbit://app/$app${if (add) "?add=1" else ""}"))
        .setPackage(context.packageName)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      return PendingIntent.getActivity(context, 0, intent, FIXED)
    }

    private fun render(context: Context, manager: AppWidgetManager, widget: Int): RemoteViews {
      val app = WidgetStore.shownBy(context, widget)
      val data = app?.let { WidgetStore.data(context, it) }
      if (app == null || data == null) {
        // After an update, the apps are there again once Thingkin has run.
        val lost = app != null && WidgetStore.apps(context).isEmpty()
        val pick = Intent(context, PickAppActivity::class.java)
          .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widget)
          .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
        return message(context, if (lost) "Open Thingkin once to show your app here" else "Tap to choose an app", if (lost) open(context, app!!, false) else PendingIntent.getActivity(context, widget, pick, FIXED))
      }
      val size = manager.getAppWidgetOptions(widget)
      val changes = WidgetStore.changes(context)
      val place = WidgetStore.place(context, widget)
      fun draw(width: String, height: String): RemoteViews {
        val view = WidgetEngine.view(context, data, changes, place, size.getInt(width, 250).coerceAtLeast(110) - 20, size.getInt(height, 250).coerceAtLeast(60) - 8)
          ?: return message(context, "Tap to open", open(context, app, false))
        return Drawing(context, widget, app, view).draw()
      }
      // Upright, a widget is as narrow as its minimum and as tall as its maximum; on its side the other way round.
      return RemoteViews(
        draw(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT),
        draw(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT),
      )
    }

    private fun message(context: Context, text: String, tapped: PendingIntent): RemoteViews {
      val root = RemoteViews(context.packageName, R.layout.crewbit_widget)
      root.removeAllViews(android.R.id.background)
      val head = RemoteViews(context.packageName, R.layout.crewbit_part_head)
      head.setTextViewText(R.id.crewbit_title, "Thingkin")
      head.setViewPadding(R.id.crewbit_title, (16 * context.resources.displayMetrics.density).toInt(), 0, 0, 0)
      root.addView(android.R.id.background, head)
      val note = RemoteViews(context.packageName, R.layout.crewbit_part_note)
      note.setTextViewText(R.id.crewbit_text, text)
      root.addView(android.R.id.background, note)
      root.setOnClickPendingIntent(android.R.id.background, tapped)
      return root
    }

    /** Draws the parts the widget's program asks for (WidgetView in shared/src/apps/widget.ts). */
    private class Drawing(val context: Context, val widget: Int, val app: String, val view: JSONObject) {
      private val small = view.getBoolean("small")
      private val large = view.getBoolean("large")

      private fun layout(id: Int) = RemoteViews(context.packageName, id)
      private fun sized(normal: Int, small: Int, large: Int) = layout(if (this.small) small else if (this.large) large else normal)
      private fun dp(n: Int) = (n * context.resources.displayMetrics.density).toInt()
      private fun list(o: JSONObject, name: String): List<JSONObject> = o.optJSONArray(name)?.let { a -> List(a.length()) { a.getJSONObject(it) } }.orEmpty()

      fun draw(): RemoteViews {
        val root = layout(R.layout.crewbit_widget)
        root.removeAllViews(android.R.id.background)
        for (part in list(view, "parts")) root.addView(android.R.id.background, part(part))
        if (view.getBoolean("opens")) root.setOnClickPendingIntent(android.R.id.background, open(context, app, false))
        return root
      }

      private fun part(p: JSONObject): RemoteViews = when (p.getString("part")) {
        "head" -> head(p)
        "numbers" -> sized(R.layout.crewbit_part_numbers, R.layout.crewbit_part_numbers_small, R.layout.crewbit_part_numbers_large).also { line ->
          for (n in list(p, "items")) {
            val cell = sized(R.layout.crewbit_part_number, R.layout.crewbit_part_number_small, R.layout.crewbit_part_number_large)
            cell.setTextViewText(R.id.crewbit_value, n.getString("value"))
            cell.setTextViewText(R.id.crewbit_label, n.getString("label"))
            line.addView(R.id.crewbit_line, cell)
          }
        }
        "chart" -> sized(R.layout.crewbit_part_chart, R.layout.crewbit_part_chart_small, R.layout.crewbit_part_chart_large).also { chart ->
          chart.setTextViewText(R.id.crewbit_label, p.getString("title"))
          chart.setTextViewText(R.id.crewbit_value, p.getString("value"))
          val bars = list(p, "bars")
          chart.setContentDescription(R.id.crewbit_line, bars.joinToString { "${it.getString("label")} ${it.getString("value")}" })
          for (b in bars) {
            val bar = layout(R.layout.crewbit_chart_bar)
            bar.setImageViewResource(R.id.crewbit_bar, if (b.optBoolean("on")) R.drawable.crewbit_bar_on else R.drawable.crewbit_bar)
            bar.setInt(R.id.crewbit_bar, "setImageLevel", b.getInt("high") * 100)
            bar.setTextViewText(R.id.crewbit_label, b.getString("label"))
            if (large) bar.setTextViewTextSize(R.id.crewbit_label, TypedValue.COMPLEX_UNIT_SP, 13f)
            chart.addView(R.id.crewbit_line, bar)
          }
        }
        "row" -> row(p)
        "keys" -> sized(R.layout.crewbit_part_line, R.layout.crewbit_part_line_small, R.layout.crewbit_part_line_large).also { line -> list(p, "keys").forEach { line.addView(R.id.crewbit_line, key(it)) } }
        "clock" -> sized(R.layout.crewbit_part_clock, R.layout.crewbit_part_clock_small, R.layout.crewbit_part_clock_large).also { c ->
          if (p.has("since")) {
            c.setChronometer(R.id.crewbit_clock, SystemClock.elapsedRealtime() - (System.currentTimeMillis() - p.getLong("since")), null, true)
          } else {
            c.setChronometer(R.id.crewbit_clock, SystemClock.elapsedRealtime(), null, false)
            c.setTextViewText(R.id.crewbit_clock, p.getString("text"))
          }
          c.setTextViewText(R.id.crewbit_label, p.getString("label"))
          list(p, "keys").forEach { c.addView(R.id.crewbit_line, key(it)) }
        }
        "big" -> sized(R.layout.crewbit_part_big, R.layout.crewbit_part_big_small, R.layout.crewbit_part_big_large).also { it.setTextViewText(R.id.crewbit_text, p.getString("text")) }
        else -> sized(R.layout.crewbit_part_note, R.layout.crewbit_part_note_small, R.layout.crewbit_part_note_large).also { it.setTextViewText(R.id.crewbit_text, p.optString("text")) }
      }

      private fun head(p: JSONObject): RemoteViews {
        val head = sized(R.layout.crewbit_part_head, R.layout.crewbit_part_head_small, R.layout.crewbit_part_head_large)
        head.setTextViewText(R.id.crewbit_title, p.getString("title"))
        if (p.has("act")) tap(head, R.id.crewbit_title, p.getString("act"))
        if (p.has("back")) {
          head.setViewVisibility(R.id.crewbit_back, View.VISIBLE)
          tap(head, R.id.crewbit_back, p.getString("back"))
        } else head.setViewPadding(R.id.crewbit_title, dp(16), 0, 0, 0)
        for (k in list(p, "keys")) {
          val key = layout(if (k.optString("look") == "main") R.layout.crewbit_head_key_main else R.layout.crewbit_head_key)
          key.setImageViewResource(R.id.crewbit_key, icon(k.optString("icon")))
          key.setContentDescription(R.id.crewbit_key, k.getString("text"))
          tap(key, R.id.crewbit_key, k.getString("act"))
          head.addView(R.id.crewbit_head_keys, key)
        }
        return head
      }

      private fun row(p: JSONObject): RemoteViews {
        val row = sized(R.layout.crewbit_part_row, R.layout.crewbit_part_row_small, R.layout.crewbit_part_row_large)
        val title = p.getString("title")
        val done = p.getBoolean("done")
        row.setTextViewText(R.id.crewbit_row_title, title)
        row.setInt(R.id.crewbit_row_title, "setPaintFlags", Paint.ANTI_ALIAS_FLAG or if (done) Paint.STRIKE_THRU_TEXT_FLAG else 0)
        row.setTextViewText(R.id.crewbit_row_sub, p.getString("sub"))
        row.setViewVisibility(R.id.crewbit_row_sub, if (p.getString("sub").isEmpty()) View.GONE else View.VISIBLE)
        if (p.optBoolean("late")) {
          if (Build.VERSION.SDK_INT >= 31) row.setColor(R.id.crewbit_row_sub, "setTextColor", R.color.crewbit_widget_danger)
          else row.setTextColor(R.id.crewbit_row_sub, context.getColor(R.color.crewbit_widget_danger))
        }
        row.setTextViewText(R.id.crewbit_row_value, p.getString("value"))
        if (p.has("act")) tap(row, R.id.crewbit_row, p.getString("act"))
        val tick = p.optJSONObject("tick") ?: return row
        val on = tick.getBoolean("on")
        row.setViewVisibility(R.id.crewbit_check, View.VISIBLE)
        row.setImageViewResource(R.id.crewbit_check, if (on) R.drawable.crewbit_widget_done else R.drawable.crewbit_widget_open)
        row.setContentDescription(R.id.crewbit_check, "${if (on) "Untick" else "Tick"} $title")
        tap(row, R.id.crewbit_check, tick.getString("act"))
        return row
      }

      private fun key(k: JSONObject): RemoteViews {
        val text = k.getString("text")
        val key: RemoteViews
        if (k.has("icon")) {
          key = layout(R.layout.crewbit_key_icon)
          key.setImageViewResource(R.id.crewbit_key, icon(k.getString("icon")))
          key.setContentDescription(R.id.crewbit_key, text)
        } else {
          key = layout(
            when (k.optString("look")) {
              "main" -> R.layout.crewbit_key_main
              "on" -> R.layout.crewbit_key_on
              "danger" -> R.layout.crewbit_key_danger
              "quiet" -> R.layout.crewbit_key_quiet
              else -> R.layout.crewbit_key
            },
          )
          key.setTextViewText(R.id.crewbit_key, text)
          if (large) key.setTextViewTextSize(R.id.crewbit_key, TypedValue.COMPLEX_UNIT_SP, 18f)
        }
        tap(key, R.id.crewbit_key, k.getString("act"))
        return key
      }

      private fun icon(name: String) = when (name) {
        "add" -> R.drawable.crewbit_icon_add
        "back" -> R.drawable.crewbit_icon_back
        "next" -> R.drawable.crewbit_icon_next
        "done" -> R.drawable.crewbit_icon_done
        "up" -> R.drawable.crewbit_icon_up
        "down" -> R.drawable.crewbit_icon_down
        "mic" -> R.drawable.crewbit_icon_mic
        "delete" -> R.drawable.crewbit_icon_delete
        "filter" -> R.drawable.crewbit_icon_filter
        else -> R.drawable.crewbit_icon_erase
      }

      private fun tap(on: RemoteViews, id: Int, act: String) {
        // The address tells one button's intent from another's.
        val address = Uri.fromParts("crewbit-widget", "$widget/$act", null)
        val intent = when {
          act == "stay" -> return
          act.startsWith("open") -> open(context, app, act == "open:add")
          act == "talk" || act.startsWith("run:") -> {
            val talk = Intent(context, TalkActivity::class.java)
              .setData(address)
              .putExtra("app", app)
              .putExtra("run", act.substringAfter("run:", ""))
              .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
            PendingIntent.getActivity(context, 0, talk, FIXED)
          }
          act.startsWith("sheet:") -> {
            val form = Intent(context, FormActivity::class.java)
              .setData(address)
              .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widget)
              .putExtra("act", act)
              .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
            PendingIntent.getActivity(context, 0, form, FIXED)
          }
          else -> PendingIntent.getBroadcast(context, 0, own(context, PRESS).setData(address).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widget).putExtra("act", act), FIXED)
        }
        on.setOnClickPendingIntent(id, intent)
      }
    }
  }
}

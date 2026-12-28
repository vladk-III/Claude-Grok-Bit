package expo.modules.homewidgets

import android.content.Context
import android.content.SharedPreferences
import android.provider.Settings
import android.util.AtomicFile
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.File
import java.io.IOException

/** The apps for the widgets, which app each one shows, and changes made on the home screen. */
object WidgetStore {
  /** The widget with all lists and the calendar (shared/src/apps/today.ts). */
  const val TODAY = "today"

  private fun prefs(context: Context): SharedPreferences = context.getSharedPreferences("crewbit-widgets", Context.MODE_PRIVATE)

  /** Whether a screen (Android's task) was opened from a widget just now, rather than brought back. */
  fun firstOpening(context: Context, task: Int): Boolean {
    // Task numbers can come round again after a restart.
    val opened = "${Settings.Global.getInt(context.contentResolver, Settings.Global.BOOT_COUNT, 0)}-$task"
    if (prefs(context).getString("opened", null) == opened) return false
    prefs(context).edit().putString("opened", opened).apply()
    return true
  }

  private fun file(context: Context, app: String) = AtomicFile(File(File(context.filesDir, "crewbit-widgets").apply { mkdirs() }, "${app.filter { it.isLetterOrDigit() || it in "_-" }}.json"))

  /** `json`: a list of {id, name, data}. True when something changed. */
  @Synchronized
  fun setApps(context: Context, json: String): Boolean {
    val list = JSONArray(json)
    val names = JSONArray()
    var changed = false
    for (i in 0 until list.length()) {
      val app = list.getJSONObject(i)
      val id = app.getString("id")
      names.put(JSONObject().put("id", id).put("name", app.getString("name")))
      val data = app.getString("data")
      if (data == stored(context, id)) continue
      val file = file(context, id)
      val out = file.startWrite()
      try {
        out.write(data.toByteArray())
        file.finishWrite(out)
      } catch (e: IOException) {
        file.failWrite(out)
        throw e
      }
      changed = true
    }
    val before = prefs(context).getString("names", null)
    if (before != names.toString()) {
      changed = true
      val now = List(names.length()) { names.getJSONObject(it).getString("id") }
      apps(context).map { it.getString("id") }.filter { it !in now }.forEach { file(context, it).delete() }
      // "apps" is where earlier versions kept them.
      prefs(context).edit().putString("names", names.toString()).remove("apps").commit()
    }
    return changed
  }

  /** {id, name} of each. */
  fun apps(context: Context): List<JSONObject> = try {
    val list = JSONArray(prefs(context).getString("names", "[]"))
    List(list.length()) { list.getJSONObject(it) }
  } catch (_: JSONException) {
    emptyList()
  }

  /** What a widget works with. The one for the day gets what the calendar has now. */
  fun data(context: Context, app: String): String? {
    val data = stored(context, app) ?: return null
    val events = (if (app == TODAY) DayEvents.read(context) else null) ?: return data
    return "${data.trimEnd().dropLast(1)},\"events\":$events}"
  }

  @Synchronized
  private fun stored(context: Context, app: String): String? = try {
    String(file(context, app).readFully(), Charsets.UTF_8)
  } catch (_: IOException) {
    null
  }

  fun shownBy(context: Context, widget: Int): String? = prefs(context).getString("widget-$widget", null)

  fun show(context: Context, widget: Int, app: String) = prefs(context).edit().putString("widget-$widget", app).remove("place-$widget").apply()

  fun forget(context: Context, widget: Int) = prefs(context).edit().remove("widget-$widget").remove("place-$widget").apply()

  /** Which of its screens a widget is on. */
  fun place(context: Context, widget: Int): String = prefs(context).getString("place-$widget", "").orEmpty()

  /** Changes the app hasn't stored yet, oldest first. */
  @Synchronized
  fun changes(context: Context): JSONArray = try {
    JSONArray(prefs(context).getString("taps", "[]"))
  } catch (_: JSONException) {
    JSONArray()
  }

  /** What to draw for a tap that opens a form (FormView in shared/src/apps/widget.ts). */
  @Synchronized
  fun form(context: Context, widget: Int, act: String): JSONObject? {
    val app = shownBy(context, widget) ?: return null
    return WidgetEngine.form(context, data(context, app) ?: return null, changes(context), place(context, widget), act)
  }

  /** Carries out a tap. True when there is something new for the app to store. */
  @Synchronized
  fun press(context: Context, widget: Int, act: String): Boolean = shownBy(context, widget)?.let { act(context, it, act, widget) } ?: false

  /** The same without a widget, for a button on a reminder. */
  @Synchronized
  fun act(context: Context, app: String, act: String, widget: Int? = null): Boolean {
    val data = data(context, app) ?: return false
    val waiting = changes(context)
    val out = WidgetEngine.press(context, data, waiting, widget?.let { place(context, it) }.orEmpty(), act) ?: return false
    val ops = out.getJSONArray("ops")
    for (i in 0 until ops.length()) waiting.put(JSONObject(ops.getJSONObject(i).getString("text")))
    val edit = prefs(context).edit()
    if (widget != null) edit.putString("place-$widget", out.getString("place"))
    if (ops.length() > 0) edit.putString("taps", waiting.toString())
    edit.commit()
    return ops.length() > 0
  }

  /** What all apps have to remind of after `from`, and whether the calendar may bring more. */
  @Synchronized
  fun reminders(context: Context, from: Long): Pair<List<JSONObject>, Boolean> {
    val changes = changes(context)
    val all = apps(context).mapNotNull { app -> data(context, app.getString("id"))?.let { WidgetEngine.reminders(context, it, changes, from) } }
    return all.flatMap { a -> a.optJSONArray("list")?.let { l -> List(l.length()) { l.getJSONObject(it) } }.orEmpty() } to all.any { it.optBoolean("look") }
  }

  @Synchronized
  fun clear(context: Context, keys: Set<String>) {
    val all = changes(context)
    val left = JSONArray()
    for (i in 0 until all.length()) all.getJSONObject(i).let { if (it.getString("key") !in keys) left.put(it) }
    prefs(context).edit().putString("taps", left.toString()).commit()
  }
}

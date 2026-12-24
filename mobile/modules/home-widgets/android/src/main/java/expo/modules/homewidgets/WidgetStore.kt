package expo.modules.homewidgets

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.util.UUID

/** What the widgets show, which app each one shows, and rows ticked on the home screen. */
object WidgetStore {
  private fun prefs(context: Context): SharedPreferences = context.getSharedPreferences("crewbit-widgets", Context.MODE_PRIVATE)

  /** True when something changed. */
  @Synchronized
  fun setApps(context: Context, json: String): Boolean {
    if (prefs(context).getString("apps", null) == json) return false
    prefs(context).edit().putString("apps", json).commit()
    return true
  }

  fun apps(context: Context): List<JSONObject> = try {
    val list = JSONArray(prefs(context).getString("apps", "[]"))
    List(list.length()) { list.getJSONObject(it) }
  } catch (_: JSONException) {
    emptyList()
  }

  fun shownBy(context: Context, widget: Int): String? = prefs(context).getString("widget-$widget", null)

  fun show(context: Context, widget: Int, app: String) = prefs(context).edit().putString("widget-$widget", app).apply()

  fun forget(context: Context, widget: Int) = prefs(context).edit().remove("widget-$widget").apply()

  fun taps(context: Context): JSONArray = try {
    JSONArray(prefs(context).getString("taps", "[]"))
  } catch (_: JSONException) {
    JSONArray()
  }

  @Synchronized
  fun addTap(context: Context, tap: JSONObject) {
    val all = taps(context).put(tap.put("key", UUID.randomUUID().toString()))
    prefs(context).edit().putString("taps", all.toString()).commit()
  }

  @Synchronized
  fun clearTaps(context: Context, keys: Set<String>) {
    val all = taps(context)
    val left = JSONArray()
    for (i in 0 until all.length()) all.getJSONObject(i).let { if (it.getString("key") !in keys) left.put(it) }
    prefs(context).edit().putString("taps", left.toString()).commit()
  }

  /** Whether a row counts as ticked: the last tap on it wins over what the app stored. */
  fun isDone(app: String, row: JSONObject, taps: JSONArray): Boolean {
    for (i in taps.length() - 1 downTo 0) {
      val tap = taps.getJSONObject(i)
      if (tap.getString("app") == app && tap.getString("row") == row.getString("id")) return tap.getBoolean("value")
    }
    return row.getBoolean("done")
  }
}

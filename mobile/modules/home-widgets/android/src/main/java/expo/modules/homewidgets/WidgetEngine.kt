package expo.modules.homewidgets

import android.content.Context
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject

/**
 * What a widget shows and what a tap does is worked out by a small JavaScript program
 * (shared/src/apps/widget.ts), the same one on Android and iPhone. It runs here without
 * starting the app.
 */
object WidgetEngine {
  private var running = false

  private external fun start(program: ByteArray): Boolean
  private external fun call(function: String, args: Array<ByteArray>): ByteArray

  @Synchronized
  private fun run(context: Context, function: String, vararg args: String): JSONObject? = try {
    if (!running) {
      System.loadLibrary("crewbitwidget")
      running = start(context.assets.open("crewbit-widget.js").use { it.readBytes() })
    }
    JSONObject(String(call(function, Array(args.size) { args[it].toByteArray() }), Charsets.UTF_8))
  } catch (e: Exception) {
    Log.e("Crewbit", "Widget: $function failed", e)
    null
  } catch (e: UnsatisfiedLinkError) {
    Log.e("Crewbit", "Widget: no engine", e)
    null
  }

  fun view(context: Context, app: String, changes: JSONArray, place: String, width: Int, height: Int): JSONObject? =
    run(context, "crewbitView", app, changes.toString(), place, JSONObject().put("now", System.currentTimeMillis()).put("width", width).put("height", height).put("typing", "form").toString())

  /** The form an entry or the filter is filled in on; null when there is no such entry. */
  fun form(context: Context, app: String, changes: JSONArray, place: String, act: String): JSONObject? =
    run(context, "crewbitForm", app, changes.toString(), place, act, System.currentTimeMillis().toString())?.takeIf { it.has("fields") }

  /** What the app has to remind of after `from`: {app, row, title, text, at} each. */
  fun reminders(context: Context, app: String, changes: JSONArray, from: Long): List<JSONObject> =
    run(context, "crewbitReminders", app, changes.toString(), from.toString())?.optJSONArray("list")?.let { a -> List(a.length()) { a.getJSONObject(it) } }.orEmpty()

  /** {place, ops: [{key, text}]} */
  fun press(context: Context, app: String, changes: JSONArray, place: String, act: String): JSONObject? =
    run(context, "crewbitPress", app, changes.toString(), place, act, System.currentTimeMillis().toString())
}

package expo.modules.homewidgets

import android.Manifest
import android.content.ContentUris
import android.content.Context
import android.content.pm.PackageManager
import android.provider.CalendarContract.Instances
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZoneOffset

/** What the phone's calendars have in the coming days, for the widget that shows the day (DayEvent in shared/src/apps/today.ts). */
object DayEvents {
  private val COLUMNS = arrayOf(Instances.TITLE, Instances.BEGIN, Instances.END, Instances.ALL_DAY, Instances.EVENT_LOCATION)

  /** Null as long as the phone's owner hasn't let Thingkin see the calendar. */
  fun read(context: Context): JSONArray? {
    if (context.checkSelfPermission(Manifest.permission.READ_CALENDAR) != PackageManager.PERMISSION_GRANTED) return null
    val zone = ZoneId.systemDefault()
    val today = LocalDate.now(zone)
    // An all-day event's times are midnight in Greenwich, wherever the phone is.
    fun here(ms: Long) = Instant.ofEpochMilli(ms).atZone(ZoneOffset.UTC).toLocalDate().atStartOfDay(zone).toInstant().toEpochMilli()
    val address = Instances.CONTENT_URI.buildUpon().also {
      ContentUris.appendId(it, today.minusDays(1).atStartOfDay(zone).toInstant().toEpochMilli())
      ContentUris.appendId(it, today.plusDays(8).atStartOfDay(zone).toInstant().toEpochMilli())
    }.build()
    val shown = "${Instances.VISIBLE} = 1 AND (${Instances.STATUS} IS NULL OR ${Instances.STATUS} != ${Instances.STATUS_CANCELED}) AND ${Instances.SELF_ATTENDEE_STATUS} != 2"
    val events = JSONArray()
    try {
      context.contentResolver.query(address, COLUMNS, shown, null, "${Instances.BEGIN} ASC")?.use { c ->
        while (c.moveToNext() && events.length() < 100) {
          val allDay = c.getInt(3) == 1
          val event = JSONObject().put("title", c.getString(0)?.trim()?.take(120)?.ifEmpty { null } ?: "(no title)")
          event.put("start", if (allDay) here(c.getLong(1)) else c.getLong(1)).put("end", if (allDay) here(c.getLong(2)) else c.getLong(2))
          if (allDay) event.put("allDay", true)
          c.getString(4)?.trim()?.take(80)?.ifEmpty { null }?.let { event.put("place", it) }
          events.put(event)
        }
      }
    } catch (e: RuntimeException) {
      Log.w("Thingkin", "The calendar can't be read", e)
      return null
    }
    return events
  }
}

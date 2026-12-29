package expo.modules.smsreader

import android.Manifest
import android.content.pm.PackageManager
import android.provider.ContactsContract.CommonDataKinds.Phone
import android.provider.ContactsContract
import android.provider.ContactsContract.CommonDataKinds.Event
import android.provider.Telephony
import androidx.core.content.ContextCompat
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class SmsPermissionException : CodedException("Permission to read text messages was not granted")

/**
 * Read-only access to the phone's SMS inbox and sent messages.
 * The app asks for READ_SMS at runtime before calling this.
 */
class SmsReaderModule : Module() {
  private val context
    get() = requireNotNull(appContext.reactContext) { "React Application Context is null" }

  override fun definition() = ModuleDefinition {
    Name("SmsReader")

    /** Names and numbers from the phone's contacts, so texts can be found by person. */
    AsyncFunction("contacts") {
      val out = mutableListOf<Map<String, String>>()
      if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED) {
        context.contentResolver.query(Phone.CONTENT_URI, arrayOf(Phone.DISPLAY_NAME, Phone.NUMBER), null, null, null)?.use { c ->
          while (c.moveToNext()) {
            out.add(mapOf("name" to (c.getString(0) ?: continue), "number" to (c.getString(1) ?: continue)))
          }
        }
      }
      out
    }

    /** Birthdays in the phone's contacts, as they are written there: 1990-03-14 or --03-14. */
    AsyncFunction("birthdays") {
      val out = mutableListOf<Map<String, String>>()
      if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED) {
        context.contentResolver.query(
          ContactsContract.Data.CONTENT_URI,
          arrayOf(ContactsContract.Data.DISPLAY_NAME, Event.START_DATE),
          "${ContactsContract.Data.MIMETYPE} = ? AND ${Event.TYPE} = ${Event.TYPE_BIRTHDAY}",
          arrayOf(Event.CONTENT_ITEM_TYPE),
          null,
        )?.use { c ->
          while (c.moveToNext()) {
            out.add(mapOf("name" to (c.getString(0) ?: continue), "day" to (c.getString(1) ?: continue)))
          }
        }
      }
      out
    }

    /** Texts with all of `words`; with `senders`, only from or to a number ending in, or a name equal to, one of them. */
    AsyncFunction("search") { words: List<String>, senders: List<String>?, sinceMillis: Double, limit: Int ->
      if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_SMS) != PackageManager.PERMISSION_GRANTED) {
        throw SmsPermissionException()
      }
      val selection = StringBuilder("${Telephony.Sms.DATE} >= ?")
      val args = mutableListOf(sinceMillis.toLong().toString())
      for (word in words) {
        selection.append(" AND ${Telephony.Sms.BODY} LIKE ?")
        args.add("%$word%")
      }
      fun matches(address: String?): Boolean {
        if (senders == null) return true
        val digits = address.orEmpty().filter(Char::isDigit)
        return senders.any { it.equals(address, ignoreCase = true) || (it.all(Char::isDigit) && digits.endsWith(it)) }
      }
      val projection = arrayOf(Telephony.Sms.ADDRESS, Telephony.Sms.BODY, Telephony.Sms.DATE, Telephony.Sms.TYPE)
      val results = mutableListOf<Map<String, Any?>>()
      context.contentResolver.query(
        Telephony.Sms.CONTENT_URI,
        projection,
        selection.toString(),
        args.toTypedArray(),
        "${Telephony.Sms.DATE} DESC"
      )?.use { cursor ->
        while (cursor.moveToNext() && results.size < limit) {
          if (!matches(cursor.getString(0))) continue
          val type = cursor.getInt(3)
          results.add(
            mapOf(
              "address" to cursor.getString(0),
              "body" to cursor.getString(1),
              "date" to cursor.getLong(2).toDouble(),
              "direction" to if (type == Telephony.Sms.MESSAGE_TYPE_SENT) "sent" else "received"
            )
          )
        }
      }
      results
    }
  }
}

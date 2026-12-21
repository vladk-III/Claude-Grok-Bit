package expo.modules.smsreader

import android.Manifest
import android.content.pm.PackageManager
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

    AsyncFunction("search") { query: String?, sinceMillis: Double, limit: Int ->
      if (ContextCompat.checkSelfPermission(context, Manifest.permission.READ_SMS) != PackageManager.PERMISSION_GRANTED) {
        throw SmsPermissionException()
      }
      val selection = StringBuilder("${Telephony.Sms.DATE} >= ?")
      val args = mutableListOf(sinceMillis.toLong().toString())
      if (!query.isNullOrBlank()) {
        selection.append(" AND (${Telephony.Sms.BODY} LIKE ? OR ${Telephony.Sms.ADDRESS} LIKE ?)")
        args.add("%$query%")
        args.add("%$query%")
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

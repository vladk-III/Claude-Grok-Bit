package expo.modules.chatmessages

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import java.io.File

private const val KEEP_MILLIS = 30L * 24 * 3600 * 1000

/** Messages seen in chat apps' notifications, on this phone only and left out of backups. */
class MessageStore private constructor(context: Context) :
  SQLiteOpenHelper(context, File(context.noBackupFilesDir, "chat-messages.db").absolutePath, null, 1) {

  override fun onCreate(db: SQLiteDatabase) {
    // Apps repeat earlier messages in each new notification; the unique rule keeps one of each.
    db.execSQL(
      "CREATE TABLE messages (app TEXT NOT NULL, chat TEXT NOT NULL, sender TEXT NOT NULL, text TEXT NOT NULL, " +
        "date INTEGER NOT NULL, UNIQUE(app, sender, text, date))"
    )
    db.execSQL("CREATE INDEX messages_date ON messages(date)")
  }

  override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit

  fun add(app: String, chat: String, sender: String, text: String, date: Long) {
    val row = ContentValues().apply {
      put("app", app)
      put("chat", chat)
      put("sender", sender)
      put("text", text)
      put("date", date)
    }
    writableDatabase.insertWithOnConflict("messages", null, row, SQLiteDatabase.CONFLICT_IGNORE)
  }

  fun prune() {
    writableDatabase.delete("messages", "date < ?", arrayOf((System.currentTimeMillis() - KEEP_MILLIS).toString()))
  }

  fun clear() {
    writableDatabase.delete("messages", null, null)
  }

  /** Newest first. */
  fun read(sinceMillis: Long, limit: Int): List<Map<String, Any?>> {
    val out = mutableListOf<Map<String, Any?>>()
    readableDatabase.rawQuery(
      "SELECT app, chat, sender, text, date FROM messages WHERE date >= ? ORDER BY date DESC LIMIT ?",
      arrayOf(sinceMillis.toString(), limit.toString())
    ).use { c ->
      while (c.moveToNext()) {
        out.add(
          mapOf(
            "app" to c.getString(0),
            "chat" to c.getString(1),
            "from" to c.getString(2),
            "text" to c.getString(3),
            "date" to c.getLong(4).toDouble()
          )
        )
      }
    }
    return out
  }

  companion object {
    @Volatile private var instance: MessageStore? = null

    fun get(context: Context): MessageStore =
      instance ?: synchronized(this) { instance ?: MessageStore(context.applicationContext).also { instance = it } }

    private fun prefs(context: Context) = context.getSharedPreferences("chat-messages", Context.MODE_PRIVATE)

    /** Off until the user connects this in the app, whatever the phone's settings say. */
    fun isOn(context: Context) = prefs(context).getBoolean("on", false)

    fun setOn(context: Context, on: Boolean) = prefs(context).edit().putBoolean("on", on).apply()
  }
}

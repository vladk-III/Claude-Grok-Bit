package expo.modules.homewidgets

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.drawable.Icon
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService

/** Opens the box for whatever is on the user's mind, from the quick settings or by holding Thingkin's icon. */
class DumpTile : TileService() {
  override fun onStartListening() {
    // A button, not a switch.
    qsTile?.apply {
      state = Tile.STATE_INACTIVE
      updateTile()
    }
  }

  override fun onClick() {
    if (isLocked) unlockAndRun { open() } else open()
  }

  @SuppressLint("StartActivityAndCollapseDeprecated")
  private fun open() {
    val box = box(this)
    if (Build.VERSION.SDK_INT >= 34) startActivityAndCollapse(PendingIntent.getActivity(this, 0, box, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
    else @Suppress("DEPRECATION") startActivityAndCollapse(box)
  }

  companion object {
    private fun box(context: Context) = Intent(context, ScreenActivity::class.java).setAction(Intent.ACTION_VIEW).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

    fun addShortcut(context: Context) {
      if (Build.VERSION.SDK_INT < 25) return
      val name = context.getString(R.string.crewbit_dump_name)
      val shortcut = ShortcutInfo.Builder(context, "dump").setShortLabel(name).setIcon(Icon.createWithResource(context, R.drawable.crewbit_icon_mic)).setIntent(box(context)).build()
      runCatching { context.getSystemService(ShortcutManager::class.java)?.setDynamicShortcuts(listOf(shortcut)) }
    }
  }
}

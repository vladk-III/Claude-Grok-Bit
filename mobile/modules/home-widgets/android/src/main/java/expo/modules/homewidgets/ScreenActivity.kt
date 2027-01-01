package expo.modules.homewidgets

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultReactActivityDelegate

/** The box that opens when a screenshot, text or a PDF is shared to Thingkin, over the app it came from. Drawn by mobile/src/Screen.tsx. */
class ScreenActivity : ReactActivity() {
  override fun getMainComponentName() = "screen"

  // Nothing to bring back: what was added is stored already.
  override fun onCreate(savedInstanceState: Bundle?) = super.onCreate(null)

  override fun createReactActivityDelegate(): ReactActivityDelegate =
    object : DefaultReactActivityDelegate(this, mainComponentName, true) {
      override fun getLaunchOptions() = Bundle().apply {
        val uri = shared(intent)
        putString("uri", uri?.toString())
        putBoolean("pdf", uri != null && (intent.type ?: contentResolver.getType(uri)) == "application/pdf")
        putString("text", intent.getStringExtra(Intent.EXTRA_TEXT)?.take(20_000))
      }
    }

  /** Only what another app hands over, not a path into Thingkin's own files. */
  private fun shared(intent: Intent): Uri? {
    val uri = intent.data ?: if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
    else @Suppress("DEPRECATION") (intent.getParcelableExtra(Intent.EXTRA_STREAM) as? Uri)
    return uri?.takeIf { it.scheme == "content" && it.authority?.startsWith(packageName) != true }
  }

  override fun invokeDefaultOnBackPressed() = finish()
}

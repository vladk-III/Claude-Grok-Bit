package expo.modules.homewidgets

import android.os.Bundle
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultReactActivityDelegate

/** The box where an agent listens and asks, over the home screen. Drawn by mobile/src/Talk.tsx; Thingkin's own screens aren't opened. */
class TalkActivity : ReactActivity() {
  override fun getMainComponentName() = "talk"

  // Nothing to bring back: what was said is stored already.
  override fun onCreate(savedInstanceState: Bundle?) = super.onCreate(null)

  override fun createReactActivityDelegate(): ReactActivityDelegate =
    object : DefaultReactActivityDelegate(this, mainComponentName, true) {
      override fun getLaunchOptions() = Bundle().apply {
        putString("app", intent.getStringExtra("app"))
        putString("run", intent.getStringExtra("run"))
      }
    }

  override fun invokeDefaultOnBackPressed() = finish()
}

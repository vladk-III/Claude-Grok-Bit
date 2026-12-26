package expo.modules.homewidgets

import android.app.Activity
import android.app.AlertDialog
import android.appwidget.AppWidgetManager
import android.content.res.Configuration
import android.os.Bundle
import android.text.InputType
import android.view.Gravity
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.widget.EditText
import android.widget.FrameLayout

/** A box to type in, over the home screen: Android has no keyboard inside a widget. Crewbit itself isn't opened. */
class TypeActivity : Activity() {
  private var dialog: AlertDialog? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val widget = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
    if (widget == AppWidgetManager.INVALID_APPWIDGET_ID) return finish()

    val dark = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
    val theme = if (dark) android.R.style.Theme_DeviceDefault_Dialog_Alert else android.R.style.Theme_DeviceDefault_Light_Dialog_Alert
    val builder = AlertDialog.Builder(this, theme)
    val long = intent.getBooleanExtra("long", false)
    val box = EditText(builder.context).apply {
      inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES or (if (long) InputType.TYPE_TEXT_FLAG_MULTI_LINE else 0)
      imeOptions = if (long) EditorInfo.IME_ACTION_NONE else EditorInfo.IME_ACTION_DONE
      maxLines = 5
      setText(savedInstanceState?.getString("text") ?: intent.getStringExtra("value"))
      setSelection(text.length)
      id = android.R.id.edit
    }
    val side = (20 * resources.displayMetrics.density).toInt()
    val frame = FrameLayout(builder.context).apply {
      setPadding(side, side / 4, side, 0)
      addView(box)
    }
    val done = {
      if (HomeWidget.press(this, widget, "typed:${box.text}")) HomeWidget.onTap?.invoke()
    }
    val shown = builder.setTitle(intent.getStringExtra("title")).setView(frame)
      .setPositiveButton("OK") { _, _ -> done() }
      .setNegativeButton("Cancel", null)
      .setOnDismissListener { finish() }
      .create()
    box.setOnEditorActionListener { _, action, _ ->
      if (action == EditorInfo.IME_ACTION_DONE) {
        done()
        shown.dismiss()
        true
      } else false
    }
    shown.window?.setGravity(Gravity.BOTTOM)
    shown.window?.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE or WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
    shown.show()
    box.requestFocus()
    dialog = shown
  }

  override fun onSaveInstanceState(out: Bundle) {
    super.onSaveInstanceState(out)
    dialog?.findViewById<EditText>(android.R.id.edit)?.let { out.putString("text", it.text.toString()) }
  }

  override fun onDestroy() {
    dialog?.setOnDismissListener(null)
    dialog?.dismiss()
    super.onDestroy()
  }
}

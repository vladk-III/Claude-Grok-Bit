package expo.modules.homewidgets

import android.Manifest
import android.app.Activity
import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.text.InputType
import android.text.format.DateFormat
import android.text.method.DigitsKeyListener
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.CheckBox
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate
import java.time.LocalTime
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale

/**
 * A form over the home screen with all fields of an entry, or of the filter, at once: Android
 * has no text boxes inside a widget. Thingkin itself isn't opened. What is on it is worked out by
 * the widget's program (FormView in shared/src/apps/widget.ts), which also stores the answer.
 */
class FormActivity : Activity() {
  private var widget = AppWidgetManager.INVALID_APPWIDGET_ID
  private lateinit var form: JSONObject
  private lateinit var message: TextView
  /** Reads what is in each field now. */
  private val answers = LinkedHashMap<String, () -> Any>()
  private val numbers = mutableListOf<EditText>()
  /** Whether a time was set, for each field that takes one. */
  private val timed = mutableListOf<() -> Boolean>()

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    widget = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID)
    // The entry may be gone since the widget was drawn.
    form = WidgetStore.form(this, widget, intent.getStringExtra("act").orEmpty()) ?: return finish()

    val fields = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      setPadding(dp(20), 0, dp(20), dp(8))
    }
    val boxes = mutableListOf<EditText>()
    for (f in objects(form, "fields")) add(fields, f, boxes)
    boxes.forEachIndexed { i, box ->
      val last = i == boxes.lastIndex
      if (box.inputType and InputType.TYPE_TEXT_FLAG_MULTI_LINE == 0) box.imeOptions = if (last) EditorInfo.IME_ACTION_DONE else EditorInfo.IME_ACTION_NEXT
      if (!last) box.setOnEditorActionListener { _, action, _ ->
        (action == EditorInfo.IME_ACTION_NEXT).also { if (it) boxes[i + 1].requestFocus() }
      }
    }

    message = text("", 16f, R.color.crewbit_widget_danger).apply {
      visibility = View.GONE
      setPadding(dp(20), dp(4), dp(20), 0)
    }
    val card = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      background = GradientDrawable().apply {
        setColor(color(R.color.crewbit_widget_bg))
        cornerRadii = FloatArray(8) { if (it < 4) dp(24).toFloat() else 0f }
      }
      // A tap on the form isn't one beside it.
      isClickable = true
      addView(head())
      addView(ScrollView(context).apply { addView(fields) }, LinearLayout.LayoutParams(MATCH, WRAP, 1f))
      addView(message)
      addView(actions())
    }
    val before = answer().toString()
    val root = FrameLayout(this).apply {
      setOnClickListener { if (answer().toString() == before) finish() else hideKeyboard() }
      importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
      val wide = minOf(resources.displayMetrics.widthPixels, dp(600))
      addView(card, FrameLayout.LayoutParams(if (wide == dp(600)) wide else MATCH, WRAP, Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL))
    }
    WindowCompat.setDecorFitsSystemWindows(window, false)
    ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
      val keys = insets.getInsets(WindowInsetsCompat.Type.ime())
      root.setPadding(bars.left, bars.top + dp(12), bars.right, keys.bottom)
      // The form's own colour goes on behind the bar at the bottom.
      card.setPadding(0, 0, 0, if (keys.bottom > 0) 0 else bars.bottom)
      WindowInsetsCompat.CONSUMED
    }
    setContentView(root)
    card.translationY = dp(48).toFloat()
    card.alpha = 0f
    card.animate().translationY(0f).alpha(1f).setDuration(180).start()

    val first = boxes.firstOrNull()
    if (form.getString("kind") == "add" && first != null) {
      window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE or WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
      first.requestFocus()
    } else {
      window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN or WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
      // Otherwise the first box takes the focus by itself.
      fields.isFocusableInTouchMode = true
      fields.requestFocus()
    }
  }

  // ---- what is on it -------------------------------------------------------------------

  private fun head(): View = LinearLayout(this).apply {
    gravity = Gravity.CENTER_VERTICAL
    setPadding(dp(20), dp(12), dp(8), dp(4))
    minimumHeight = dp(60)
    addView(text(form.getString("title"), 22f, R.color.crewbit_widget_text).apply {
      typeface = Typeface.DEFAULT_BOLD
      maxLines = 1
      ellipsize = android.text.TextUtils.TruncateAt.END
    }, LinearLayout.LayoutParams(0, WRAP, 1f))
    val remove = form.optJSONObject("remove") ?: return@apply
    var sure = !remove.has("sure")
    addView(text(remove.getString("text"), 17f, R.color.crewbit_widget_danger).apply {
      gravity = Gravity.CENTER
      minHeight = dp(48)
      setPadding(dp(12), 0, dp(12), 0)
      setOnClickListener {
        if (sure) send(remove.getString("act"))
        else {
          sure = true
          text = remove.getString("sure")
        }
      }
    })
  }

  private fun actions(): View = LinearLayout(this).apply {
    setPadding(dp(20), dp(10), dp(20), dp(14))
    val space = LinearLayout.LayoutParams(0, dp(54), 1f)
    addView(button("Cancel", false) { finish() }, space)
    addView(button(form.getString("save"), true) { save() }, LinearLayout.LayoutParams(0, dp(54), 1.6f).apply { marginStart = dp(10) })
  }

  private fun add(to: LinearLayout, f: JSONObject, boxes: MutableList<EditText>) {
    val name = f.getString("name")
    val label = f.getString("label")
    val kind = f.getString("kind")
    if (kind == "check") {
      val box = CheckBox(this).apply {
        text = label
        textSize = 19f
        setTextColor(color(R.color.crewbit_widget_text))
        buttonTintList = ColorStateList(arrayOf(intArrayOf(android.R.attr.state_checked), intArrayOf()), intArrayOf(color(R.color.crewbit_widget_accent), color(R.color.crewbit_widget_muted)))
        isChecked = f.optBoolean("on")
        minHeight = dp(52)
        setPadding(dp(8), 0, 0, 0)
      }
      answers[name] = { box.isChecked }
      to.addView(box, spaced(8))
      return
    }
    to.addView(text(label, 16f, R.color.crewbit_widget_muted), spaced(12))
    when (kind) {
      "pick" -> {
        val picked = strings(f, "picked").toMutableList()
        val chips = Chips(this)
        fun draw() {
          chips.removeAllViews()
          for (o in objects(f, "options")) {
            val id = o.getString("id")
            chips.addView(chip(o.getString("text"), id in picked) {
              val was = id in picked
              if (!f.optBoolean("many")) picked.clear()
              if (was) picked.remove(id) else picked.add(id)
              draw()
            })
          }
        }
        draw()
        answers[name] = { JSONArray(picked) }
        to.addView(chips, spaced(6))
      }
      "date" -> to.addView(days(name, f), spaced(6))
      "time" -> to.addView(times(name, f), spaced(6))
      "range" -> {
        val line = LinearLayout(this)
        val ends = strings(f, "ends")
        val two = listOf("At least", "At most").mapIndexed { i, hint ->
          box(ends.getOrElse(i) { "" }, "number", "$label: ${hint.lowercase()}").apply { this.hint = hint }
        }
        two.forEachIndexed { i, box -> line.addView(box, LinearLayout.LayoutParams(0, WRAP, 1f).apply { if (i > 0) marginStart = dp(10) }) }
        boxes.addAll(two)
        answers[name] = { JSONArray(two.map { plain(it) }) }
        to.addView(line, spaced(6))
      }
      else -> {
        val box = box(f.optString("value"), kind, label)
        boxes.add(box)
        answers[name] = { if (kind == "number") plain(box) else box.text.toString().trim() }
        to.addView(box, spaced(6))
        val near = objects(f, "near")
        if (near.isNotEmpty()) to.addView(Chips(this).apply {
          for (n in near) addView(chip(n.getString("text"), false) {
            box.setText(n.getString("value"))
            box.setSelection(box.text.length)
          })
        }, spaced(8))
      }
    }
  }

  private fun days(name: String, f: JSONObject): View {
    var day = f.optString("value")
    val chips = Chips(this)
    val near = objects(f, "near")
    fun draw() {
      chips.removeAllViews()
      for (n in near) chips.addView(chip(n.getString("text"), n.getString("value") == day) {
        day = n.getString("value")
        draw()
      })
      val date = runCatching { LocalDate.parse(day.take(10)) }.getOrNull()
      val other = date != null && near.none { it.getString("value") == day }
      chips.addView(chip(if (other) date!!.format(DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM)) else "Pick a day", other) {
        hideKeyboard()
        val from = date ?: LocalDate.now()
        DatePickerDialog(this, { _, y, m, d ->
          day = LocalDate.of(y, m + 1, d).toString()
          draw()
        }, from.year, from.monthValue - 1, from.dayOfMonth).show()
      })
      chips.addView(chip("No date", day.isEmpty()) {
        day = ""
        draw()
      })
    }
    draw()
    answers[name] = { day }
    return chips
  }

  private fun times(name: String, f: JSONObject): View {
    var time = f.optString("value")
    val chips = Chips(this)
    val near = objects(f, "near")
    fun draw() {
      chips.removeAllViews()
      for (n in near) chips.addView(chip(n.getString("text"), n.getString("value") == time) {
        time = n.getString("value")
        draw()
      })
      val set = runCatching { LocalTime.parse(time) }.getOrNull()
      val other = set != null && near.none { it.getString("value") == time }
      chips.addView(chip(if (other) set!!.format(DateTimeFormatter.ofPattern(if (DateFormat.is24HourFormat(this)) "HH:mm" else "h:mm a")) else "Pick a time", other) {
        hideKeyboard()
        val from = set ?: LocalTime.now().plusHours(1).withMinute(0)
        TimePickerDialog(this, { _, h, m ->
          time = "%02d:%02d".format(Locale.ROOT, h, m)
          draw()
        }, from.hour, from.minute, DateFormat.is24HourFormat(this)).show()
      })
      chips.addView(chip("No time", time.isEmpty()) {
        time = ""
        draw()
      })
    }
    draw()
    answers[name] = { time }
    timed.add { time.isNotEmpty() }
    return chips
  }

  // ---- what it does --------------------------------------------------------------------

  private fun answer() = JSONObject().apply {
    put("kind", form.getString("kind"))
    put("table", form.getString("table"))
    if (form.has("row")) put("row", form.getString("row"))
    put("values", JSONObject().apply { for ((name, read) in answers) put(name, read()) })
  }

  /** The program reads numbers with a point. */
  private fun plain(box: EditText) = box.text.toString().trim().replace(',', '.')

  private fun save() {
    val wrong = numbers.firstOrNull { plain(it).isNotEmpty() && plain(it).toDoubleOrNull() == null }
    if (wrong != null) {
      wrong.requestFocus()
      return say("That isn't a number.")
    }
    send("put:${answer()}")
  }

  private fun send(act: String) {
    val stored = HomeWidget.press(this, widget, act)
    if (stored) HomeWidget.onTap?.invoke()
    if (!stored && form.has("empty")) return say(form.getString("empty"))
    // Asked for with the first reminder; Android itself keeps from asking again and again.
    if (stored && Build.VERSION.SDK_INT >= 33 && !Reminders.allowed(this) && timed.any { it() }) requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
    else finish()
  }

  override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
    super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    finish()
  }

  private fun say(what: String) {
    message.text = what
    message.visibility = View.VISIBLE
    message.announceForAccessibility(what)
  }

  private fun hideKeyboard() {
    getSystemService(InputMethodManager::class.java)?.hideSoftInputFromWindow(window.decorView.windowToken, 0)
  }

  // ---- pieces --------------------------------------------------------------------------

  private fun dp(n: Int) = (n * resources.displayMetrics.density).toInt()
  private fun color(id: Int) = getColor(id)
  private fun objects(o: JSONObject, name: String): List<JSONObject> = o.optJSONArray(name)?.let { a -> List(a.length()) { a.getJSONObject(it) } }.orEmpty()
  private fun strings(o: JSONObject, name: String): List<String> = o.optJSONArray(name)?.let { a -> List(a.length()) { a.getString(it) } }.orEmpty()
  private fun spaced(top: Int) = LinearLayout.LayoutParams(MATCH, WRAP).apply { topMargin = dp(top) }
  private fun round(fill: Int) = GradientDrawable().apply {
    setColor(color(fill))
    cornerRadius = dp(12).toFloat()
  }

  private fun text(what: String, size: Float, tint: Int) = TextView(this).apply {
    text = what
    textSize = size
    setTextColor(color(tint))
  }

  private fun box(value: String, kind: String, label: String) = EditText(this).apply {
    when (kind) {
      "number" -> {
        isSingleLine = true
        // Phones differ in which of these their number keys offer.
        keyListener = DigitsKeyListener.getInstance("0123456789.,-")
        setRawInputType(InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL or InputType.TYPE_NUMBER_FLAG_SIGNED)
        numbers.add(this)
      }
      "long" -> {
        inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES or InputType.TYPE_TEXT_FLAG_MULTI_LINE
        minLines = 2
        maxLines = 5
        gravity = Gravity.TOP
      }
      else -> {
        inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
        maxLines = 1
      }
    }
    setText(value)
    setSelection(text.length)
    contentDescription = label
    textSize = 19f
    setTextColor(color(R.color.crewbit_widget_text))
    setHintTextColor(color(R.color.crewbit_widget_muted))
    background = round(R.color.crewbit_widget_key)
    minHeight = dp(54)
    setPadding(dp(14), dp(12), dp(14), dp(12))
  }

  private fun chip(what: String, on: Boolean, tapped: () -> Unit) = text(what, 17f, if (on) R.color.crewbit_widget_on_accent else R.color.crewbit_widget_text).apply {
    background = round(if (on) R.color.crewbit_widget_accent else R.color.crewbit_widget_key)
    gravity = Gravity.CENTER
    minHeight = dp(48)
    minWidth = dp(60)
    setPadding(dp(16), 0, dp(16), 0)
    isSelected = on
    setOnClickListener { tapped() }
  }

  private fun button(what: String, main: Boolean, tapped: () -> Unit) = text(what, 18f, if (main) R.color.crewbit_widget_on_accent else R.color.crewbit_widget_text).apply {
    background = round(if (main) R.color.crewbit_widget_accent else R.color.crewbit_widget_key)
    gravity = Gravity.CENTER
    typeface = Typeface.DEFAULT_BOLD
    setOnClickListener { tapped() }
  }

  /** Buttons side by side, going on in the next line where there's no room. */
  private class Chips(context: Context) : ViewGroup(context) {
    private val gap = (8 * resources.displayMetrics.density).toInt()

    /** Puts each in its place when `place` is set; returns the height. */
    private fun flow(width: Int, place: Boolean): Int {
      var x = 0
      var y = 0
      var high = 0
      for (i in 0 until childCount) {
        val c = getChildAt(i)
        if (x > 0 && x + c.measuredWidth > width) {
          x = 0
          y += high + gap
          high = 0
        }
        if (place) c.layout(x, y, x + c.measuredWidth, y + c.measuredHeight)
        x += c.measuredWidth + gap
        high = maxOf(high, c.measuredHeight)
      }
      return y + high
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
      val width = MeasureSpec.getSize(widthMeasureSpec)
      for (i in 0 until childCount) getChildAt(i).measure(MeasureSpec.makeMeasureSpec(width, MeasureSpec.AT_MOST), MeasureSpec.UNSPECIFIED)
      setMeasuredDimension(width, flow(width, false))
    }

    override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
      flow(r - l, true)
    }
  }

  private companion object {
    const val MATCH = ViewGroup.LayoutParams.MATCH_PARENT
    const val WRAP = ViewGroup.LayoutParams.WRAP_CONTENT
  }
}

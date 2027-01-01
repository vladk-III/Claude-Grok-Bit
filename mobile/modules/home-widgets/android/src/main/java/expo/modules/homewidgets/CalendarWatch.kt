package expo.modules.homewidgets

import android.Manifest
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.provider.CalendarContract

/**
 * Has Android wake Thingkin as soon as something in the calendar changes, also with the app
 * closed, so the widget and the notices before events are never behind. Told in two ways,
 * as a phone may hold back either: the calendar's own broadcast, and a job waiting for a change.
 */
object CalendarWatch {
  private const val JOB = 7301

  /** `again`: the job that is running now has to be set up anew for the next change. */
  fun start(context: Context, again: Boolean = false) {
    if (context.checkSelfPermission(Manifest.permission.READ_CALENDAR) != PackageManager.PERMISSION_GRANTED) return
    val jobs = context.getSystemService(JobScheduler::class.java) ?: return
    if (!again && jobs.getPendingJob(JOB) != null) return
    jobs.schedule(
      JobInfo.Builder(JOB, ComponentName(context, CalendarJob::class.java))
        .addTriggerContentUri(JobInfo.TriggerContentUri(CalendarContract.CONTENT_URI, JobInfo.TriggerContentUri.FLAG_NOTIFY_FOR_DESCENDANTS))
        .setTriggerContentUpdateDelay(500)
        .setTriggerContentMaxDelay(3000)
        .build(),
    )
  }

  fun changed(context: Context) {
    HomeWidget.updateAll(context)
    // Thingkin's own screens, if they are open.
    HomeWidget.onTap?.invoke()
  }
}

class CalendarJob : JobService() {
  override fun onStartJob(params: JobParameters): Boolean {
    CalendarWatch.changed(applicationContext)
    CalendarWatch.start(applicationContext, true)
    return false
  }

  override fun onStopJob(params: JobParameters) = false
}

/** Open to the calendar, which is another app; all it can do is have Thingkin look again. */
class CalendarReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action == Intent.ACTION_PROVIDER_CHANGED) CalendarWatch.changed(context)
  }
}

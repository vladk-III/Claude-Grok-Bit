package com.write4me.llama_flutter_android

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Carries on helping after the phone restarted or the app was updated, if it should help overnight. */
class ClusterWorkerReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (ClusterWorkerService.helping(context).exists() && ClusterWorkerService.overnight(context).exists()) {
            ClusterWorkerService.start(context)
        }
    }
}

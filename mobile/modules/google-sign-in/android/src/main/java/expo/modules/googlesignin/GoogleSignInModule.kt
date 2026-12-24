package expo.modules.googlesignin

import android.app.Activity
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.AuthorizationResult
import com.google.android.gms.auth.api.identity.ClearTokenRequest
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.common.api.Scope
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val REQUEST = 7401

/** "Sign in with Google" by the phone itself: pick an account, allow, done. Later tokens come without asking. */
class GoogleSignInModule : Module() {
  private var waiting: Promise? = null

  override fun definition() = ModuleDefinition {
    Name("GoogleSignIn")

    /** With `ask` false nothing is shown: if the user is needed, it fails with ERR_GOOGLE_SIGN_IN_NEEDED. */
    AsyncFunction("authorize") { scopes: List<String>, ask: Boolean, staleToken: String?, promise: Promise ->
      val context = appContext.reactContext ?: return@AsyncFunction promise.reject(problem("The app isn't ready yet."))
      val client = Identity.getAuthorizationClient(context)
      val authorize = {
        client.authorize(AuthorizationRequest.builder().setRequestedScopes(scopes.map { Scope(it) }).build())
          .addOnSuccessListener { result -> if (result.hasResolution()) show(result, ask, promise) else done(result, promise) }
          .addOnFailureListener { promise.reject(explain(it)) }
      }
      if (staleToken == null) authorize()
      else client.clearToken(ClearTokenRequest.builder().setToken(staleToken).build()).addOnCompleteListener { authorize() }
    }

    OnActivityResult { activity, payload ->
      if (payload.requestCode != REQUEST) return@OnActivityResult
      val promise = waiting ?: return@OnActivityResult
      waiting = null
      if (payload.resultCode != Activity.RESULT_OK) {
        promise.reject(problem("Sign-in was cancelled."))
        return@OnActivityResult
      }
      try {
        done(Identity.getAuthorizationClient(activity).getAuthorizationResultFromIntent(payload.data), promise)
      } catch (e: Exception) {
        promise.reject(explain(e))
      }
    }
  }

  private fun show(result: AuthorizationResult, ask: Boolean, promise: Promise) {
    val activity = appContext.currentActivity
    val intent = result.pendingIntent
    if (!ask || activity == null || intent == null) {
      promise.reject(CodedException("ERR_GOOGLE_SIGN_IN_NEEDED", "Google needs you to sign in again.", null))
      return
    }
    waiting?.reject(problem("Sign-in was started again."))
    waiting = promise
    try {
      activity.startIntentSenderForResult(intent.intentSender, REQUEST, null, 0, 0, 0)
    } catch (e: Exception) {
      waiting = null
      promise.reject(explain(e))
    }
  }

  private fun done(result: AuthorizationResult, promise: Promise) {
    val token = result.accessToken
    if (token == null) promise.reject(problem("Google gave no access."))
    else promise.resolve(mapOf("accessToken" to token, "scope" to result.grantedScopes.joinToString(" ")))
  }

  private fun problem(message: String) = CodedException("ERR_GOOGLE_SIGN_IN", message, null)

  private fun explain(e: Exception): CodedException {
    val code = (e as? ApiException)?.statusCode
    return CodedException(
      "ERR_GOOGLE_SIGN_IN",
      when (code) {
        7 -> "There's no internet connection."
        10 -> "Google doesn't know this copy of the app yet (see docs/google-sign-in.md)."
        16 -> "Sign-in was cancelled."
        else -> e.message ?: "Google sign-in failed."
      },
      e,
    )
  }
}

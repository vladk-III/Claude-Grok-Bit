#include <jni.h>
#include <stdlib.h>
#include <string.h>

#include "engine.h"

// Texts travel as UTF-8 bytes: Java's own C strings can't hold emoji.
static jbyteArray bytes(JNIEnv *env, const char *text) {
  jsize size = (jsize)strlen(text);
  jbyteArray out = (*env)->NewByteArray(env, size);
  if (out) (*env)->SetByteArrayRegion(env, out, 0, size, (const jbyte *)text);
  return out;
}

JNIEXPORT jboolean JNICALL Java_expo_modules_homewidgets_WidgetEngine_start(JNIEnv *env, jobject self, jbyteArray program) {
  jsize size = (*env)->GetArrayLength(env, program);
  // QuickJS wants a zero after the program.
  char *text = calloc(1, (size_t)size + 1);
  if (!text) return JNI_FALSE;
  (*env)->GetByteArrayRegion(env, program, 0, size, (jbyte *)text);
  bool ok = engine_start((Text){text, (size_t)size});
  free(text);
  return ok ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT jbyteArray JNICALL Java_expo_modules_homewidgets_WidgetEngine_call(JNIEnv *env, jobject self, jstring function, jobjectArray args) {
  jclass failure = (*env)->FindClass(env, "java/lang/IllegalStateException");
  if (!engine_ready()) {
    (*env)->ThrowNew(env, failure, "The widget engine isn't running");
    return NULL;
  }
  int count = (int)(*env)->GetArrayLength(env, args);
  if (count > 8) count = 8;
  Text texts[8];
  jbyteArray arrays[8];
  for (int i = 0; i < count; i++) {
    arrays[i] = (jbyteArray)(*env)->GetObjectArrayElement(env, args, i);
    texts[i].size = (size_t)(*env)->GetArrayLength(env, arrays[i]);
    texts[i].at = (const char *)(*env)->GetByteArrayElements(env, arrays[i], NULL);
  }
  const char *name = (*env)->GetStringUTFChars(env, function, NULL);
  bool ok = false;
  char *result = engine_call(name, texts, count, &ok);
  (*env)->ReleaseStringUTFChars(env, function, name);
  for (int i = 0; i < count; i++) (*env)->ReleaseByteArrayElements(env, arrays[i], (jbyte *)texts[i].at, JNI_ABORT);
  jbyteArray out = NULL;
  if (ok && result) out = bytes(env, result);
  else (*env)->ThrowNew(env, failure, result ? result : "out of memory");
  free(result);
  return out;
}

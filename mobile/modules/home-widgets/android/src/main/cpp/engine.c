#include "engine.h"

#include <stdlib.h>
#include <string.h>

#include "quickjs.h"

static JSRuntime *runtime;
static JSContext *context;

static char *copy(const char *text) {
  size_t size = strlen(text) + 1;
  char *out = malloc(size);
  if (out) memcpy(out, text, size);
  return out;
}

static char *problem(void) {
  JSValue error = JS_GetException(context);
  const char *text = JS_ToCString(context, error);
  char *out = copy(text ? text : "unknown error");
  if (text) JS_FreeCString(context, text);
  JS_FreeValue(context, error);
  return out;
}

bool engine_ready(void) { return context != NULL; }

bool engine_start(Text program) {
  if (context) return true;
  runtime = JS_NewRuntime();
  if (!runtime) return false;
  JS_SetMemoryLimit(runtime, 64 * 1024 * 1024);
  context = JS_NewContext(runtime);
  if (context) {
    JS_UpdateStackTop(runtime);
    JSValue out = JS_Eval(context, program.at, program.size, "widget.js", JS_EVAL_TYPE_GLOBAL);
    bool ok = !JS_IsException(out);
    JS_FreeValue(context, out);
    if (ok) return true;
    free(problem());
    JS_FreeContext(context);
    context = NULL;
  }
  JS_FreeRuntime(runtime);
  runtime = NULL;
  return false;
}

char *engine_call(const char *function, const Text *args, int count, bool *ok) {
  // Android calls from more than one thread, one at a time; each has a stack of its own.
  JS_UpdateStackTop(runtime);
  JSValue values[8];
  if (count > 8) count = 8;
  for (int i = 0; i < count; i++) values[i] = JS_NewStringLen(context, args[i].at, args[i].size);
  JSValue global = JS_GetGlobalObject(context);
  JSValue called = JS_GetPropertyStr(context, global, function);
  JSValue result = JS_Call(context, called, global, count, values);
  *ok = !JS_IsException(result);
  char *out;
  if (*ok) {
    const char *text = JS_ToCString(context, result);
    out = copy(text ? text : "");
    if (text) JS_FreeCString(context, text);
  } else {
    out = problem();
  }
  JS_FreeValue(context, result);
  JS_FreeValue(context, called);
  JS_FreeValue(context, global);
  for (int i = 0; i < count; i++) JS_FreeValue(context, values[i]);
  return out;
}

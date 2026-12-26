// Runs the widget's program (assets/crewbit-widget.js) in QuickJS, a small JavaScript engine.
#pragma once
#include <stdbool.h>
#include <stddef.h>

typedef struct Text {
  const char *at;
  size_t size;
} Text;

bool engine_start(Text program);
bool engine_ready(void);
// Calls a global function with texts. The result, or what went wrong (*ok is false), is to be freed.
char *engine_call(const char *function, const Text *args, int count, bool *ok);

// try <program> : reads lines "function<TAB>arg<TAB>arg..." and prints each result.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "engine.h"

int main(int argc, char **argv) {
  FILE *file = argc > 1 ? fopen(argv[1], "rb") : NULL;
  if (!file) return 2;
  char *program = calloc(1, 4 << 20);
  size_t size = fread(program, 1, (4 << 20) - 1, file);
  fclose(file);
  if (!engine_start((Text){program, size})) return 3;
  char *line = NULL;
  size_t room = 0;
  ssize_t length;
  while ((length = getline(&line, &room, stdin)) > 0) {
    if (line[length - 1] == '\n') line[--length] = 0;
    char *parts[9];
    int n = 0;
    for (char *at = line; at && n < 9; n++) {
      parts[n] = at;
      at = strchr(at, '\t');
      if (at) *at++ = 0;
    }
    Text args[8];
    for (int i = 1; i < n; i++) args[i - 1] = (Text){parts[i], strlen(parts[i])};
    bool ok = false;
    char *out = engine_call(parts[0], args, n - 1, &ok);
    printf("%s%s\n", ok ? "" : "ERROR ", out);
    free(out);
  }
  return 0;
}

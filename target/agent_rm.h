/* agent_rm.h - /dev/vigil resource manager (see agent_rm.c). */
#ifndef AGENT_RM_H
#define AGENT_RM_H
#include <stddef.h>

/* Runs one command line, writes one JSON result. Must be thread-safe. */
typedef void (*rm_runner_t)(const char *line, char *out, size_t len);

/* Attach /dev/vigil and serve it on a thread of its own. Returns EOK or an errno. */
int rm_start(rm_runner_t run);

#endif

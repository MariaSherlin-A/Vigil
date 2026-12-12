/* agent_atk.h - the agent's attacks: start them, track them, always clean them up. */
#ifndef AGENT_ATK_H
#define AGENT_ATK_H
#include <stddef.h>
#include <sys/types.h>

enum atk_origin { ATK_FROM_HOST, ATK_FROM_QNX };   /* TCP bridge, or /dev/vigil on the target */

/* Set up the shared output pipe of the helper tools. Returns its read end, or -1. */
int atk_init(void);

/* One command word set (already split and checked by the caller's grammar).
 * Each writes one JSON result object into out. Returns EOK or an errno. */
int atk_crash(const char *proc, int sig, char *out, size_t len);
int atk_core(const char *proc, const char *name, int origin, char *out, size_t len);
int atk_hang(const char *proc, long ms, int origin, char *out, size_t len);
int atk_storm(long prio, long threads, long ms, const char *type, long uid, int origin,
              char *out, size_t len);
int atk_probe(const char *type, long uid, int origin, char *out, size_t len);
/* Escape test: the probe, launched as type/uid, tries every right against the loop process,
 * its command channel (may be NULL) and the "name=type,..." list in reach (may be NULL). */
int atk_escape(const char *type, long uid, const char *loop, const char *chan, const char *reach,
               int origin, char *out, size_t len);
int atk_status(char *out, size_t len);

/* Kernel trace for `seconds` into /tmp/<name>.kev, then upload it to the host
 * (curl -T <url>/<name>.kev). full: all event classes; else no kernel calls/interrupts. */
int atk_trace(long seconds, const char *name, int full, int origin, char *out, size_t len);
void atk_set_upload(const char *url);

/* Put a labelled user event into the running kernel trace. */
int atk_mark(const char *label, char *out, size_t len);

/* Stop every running attack started from `origin` (or all, with origin < 0):
 * SIGTERM to each helper, and SIGCONT straight to any process a hang froze. */
int atk_release(int origin, char *out, size_t len);

/* Collect finished helpers. For each one, `emit` gets a JSON line. A hang whose helper
 * died abnormally gets a SIGCONT to its target here, so nothing stays frozen. */
void atk_reap(void (*emit)(const char *line));

/* Read helper output from the pipe and pass each complete JSON line to `emit`. */
void atk_read_pipe(void (*emit)(const char *line));

/* Log one line to slog2 (buffer set "vigil"); also used by the agent for findings. */
void atk_log(const char *fmt, ...) __attribute__((format(printf, 1, 2)));

#endif

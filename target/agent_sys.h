/* agent_sys.h - the agent's view of the system (see agent_sys.c). SIMULATION. */
#ifndef AGENT_SYS_H
#define AGENT_SYS_H
#include <stddef.h>
#include "vigil.h"

#include <sys/types.h>

#define SYS_SEND_TIMEOUT_NS 1000000000ULL      /* 1 s per message to a server */

/* Find a running process by program name. EOK, ESRCH or EINVAL. */
int sys_find_pid(const char *name, pid_t *pid);

/* Send one command to a named Vigil server. Returns EOK or an errno. */
int sys_send(const char *name, int type, int arg, void *reply, size_t reply_len);

/* Write the process map (processes + who-talks-to-whom) as one JSON line. */
int sys_proc_json(char *out, size_t len);

#endif
